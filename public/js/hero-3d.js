// Homepage hero: an Iron Culture tub in 3D that travels with the scroll.
//
// It sits in a fixed layer beside the hero headline. As the visitor scrolls
// it stays on screen, the lid unscrews and lifts away, a puff of powder
// rises, then the tub shrinks and fades out before the products arrive.
// Every step is tied to scroll position, so scrolling back plays it in
// reverse.
//
// Wide desktop only (1200px and up, where the headline leaves room).
// Phones, reduced motion, Save-Data, low-core devices and browsers without
// WebGL keep the photograph alone, and Three.js is never downloaded.

const mount = document.querySelector("[data-hero-3d]");
const hero = document.querySelector("[data-hero]");

const wide = window.matchMedia("(min-width: 1200px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

// Camera distance: the tub fills about half the hero's height.
const DISTANCE = 10.5;

// Scroll timeline, as a share of the scroll distance (see readScroll).
const OPEN_FROM = 0.22;
const OPEN_TO = 0.55;
const DUST_FROM = 0.4;
const DUST_TO = 0.85;
const LEAVE_FROM = 0.62;
const LEAVE_TO = 1;

function canRender() {
  if (!mount || !hero || !wide.matches || reducedMotion.matches) return false;
  if (navigator.connection?.saveData) return false;
  if ((navigator.hardwareConcurrency ?? 8) < 4) return false;

  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") || probe.getContext("webgl"));
  } catch {
    return false;
  }
}

if (canRender()) {
  start().catch((error) => {
    mount.remove();
    hero?.classList.remove("has-3d");
    console.warn("Hero 3D skipped.", error);
  });
} else {
  mount?.remove();
}

async function start() {
  const THREE = await import("/vendor/three/three.module.min.js");
  const logo = await loadImage("/images/logo.png");
  await document.fonts?.ready;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(THREE, renderer);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  camera.position.set(0, 1.15, DISTANCE);
  camera.lookAt(0, 0.12, 0);

  // Key light from the upper left, a brand-red rim from behind on the right.
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(-4, 5, 5);
  const rim = new THREE.DirectionalLight(0xff2a1a, 5);
  rim.position.set(4.5, 1.5, -3.5);
  const fill = new THREE.DirectionalLight(0xffffff, 0.25);
  fill.position.set(3, -1, 4);
  scene.add(key, rim, fill);

  const tub = buildTub(THREE, renderer, logo);
  const dust = buildDust(THREE);
  const rig = new THREE.Group();
  rig.add(tub.holder, dust.points);
  const shadow = contactShadow(THREE);
  scene.add(rig, shadow);

  // ---------- Loop state (declared first: observers ask for frames) ----------

  let running = false;
  let last = 0;
  let gone = false;
  let enabled = true;
  const born = performance.now();

  const state = {
    scroll: 0,
    scrollTarget: 0,
    tiltX: 0,
    tiltY: 0,
    tiltXTarget: 0,
    tiltYTarget: 0,
    spin: 0,
  };

  // ---------- Placement ----------
  // The layer starts lined up with the hero, rises with the page until it
  // meets the sticky header, then holds there: the tub travels with the
  // visitor, centred in the space below the header.

  const header = document.querySelector(".site-header");
  let heroTop = 0;
  let headerHeight = 0;

  function place() {
    heroTop = hero.getBoundingClientRect().top + window.scrollY;
    headerHeight = header?.offsetHeight ?? 0;
    const height = Math.min(hero.offsetHeight, window.innerHeight - headerHeight);
    mount.style.setProperty("--tub-height", `${height}px`);
    follow();
  }

  function follow() {
    const top = Math.max(heroTop - window.scrollY, headerHeight);
    mount.style.transform = `translate3d(0, ${top}px, 0)`;
  }

  function resize() {
    place();
    const { width, height } = mount.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Keep the whole tub in frame in a narrow column.
    camera.position.z = camera.aspect < 0.62 ? DISTANCE * (0.62 / camera.aspect) : DISTANCE;
    camera.updateProjectionMatrix();
    requestFrame();
  }

  new ResizeObserver(resize).observe(hero);
  window.addEventListener("resize", resize);

  // The whole sequence plays out over a little more than the hero's height.
  function readScroll() {
    const distance = Math.max(hero.offsetHeight * 1.05, 1);
    state.scrollTarget = clamp(window.scrollY / distance, 0, 1);
    follow();
    requestFrame();
  }

  window.addEventListener("scroll", readScroll, { passive: true });
  readScroll();

  if (finePointer.matches) {
    window.addEventListener("pointermove", (event) => {
      state.tiltYTarget = (event.clientX / window.innerWidth - 0.5) * 0.35;
      state.tiltXTarget = (event.clientY / window.innerHeight - 0.5) * 0.16;
      requestFrame();
    }, { passive: true });

    document.documentElement.addEventListener("pointerleave", () => {
      state.tiltXTarget = 0;
      state.tiltYTarget = 0;
    });
  }

  document.addEventListener("visibilitychange", requestFrame);

  // Turn off cleanly if the viewport narrows or the user asks for less motion.
  const stop = () => {
    if (wide.matches && !reducedMotion.matches) return;
    enabled = false;
    mount.classList.remove("is-ready");
    hero.classList.remove("has-3d");
  };
  wide.addEventListener("change", stop);
  reducedMotion.addEventListener("change", stop);

  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    enabled = false;
    mount.remove();
    hero.classList.remove("has-3d");
  });

  function requestFrame() {
    if (running || !enabled || document.hidden) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  function frame(now) {
    if (!enabled || document.hidden) {
      running = false;
      return;
    }

    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    const follow = 1 - Math.exp(-dt * 8);
    const ease = 1 - Math.exp(-dt * 6);
    state.scroll += (state.scrollTarget - state.scroll) * follow;
    state.tiltX += (state.tiltXTarget - state.tiltX) * ease;
    state.tiltY += (state.tiltYTarget - state.tiltY) * ease;

    const p = state.scroll;
    const intro = easeOutExpo(clamp((now - born - 250) / 1600, 0, 1));
    const open = smoothstep(OPEN_FROM, OPEN_TO, p);
    const puff = clamp((p - DUST_FROM) / (DUST_TO - DUST_FROM), 0, 1);
    const leave = smoothstep(LEAVE_FROM, LEAVE_TO, p);

    // Fully gone: hide the layer and sleep until the visitor scrolls back.
    if (leave >= 0.999 && state.scrollTarget >= 1) {
      if (!gone) {
        gone = true;
        mount.style.setProperty("--tub-fade", "0");
      }
      running = false;
      return;
    }
    gone = false;

    // The idle turn slows to a stop while the lid comes off, so the opening
    // reads clearly; scroll adds its own turn throughout.
    state.spin += dt * 0.22 * (1 - open * 0.85);
    const t = (now - born) / 1000;

    rig.rotation.y =
      -0.2 + state.spin + p * Math.PI * 0.9 + state.tiltY + (1 - intro) * -1.2;
    // Tip the open top toward the viewer to show what's inside.
    rig.rotation.x = 0.05 + state.tiltX + open * 0.42 - leave * 0.2;
    rig.rotation.z = -0.06 + open * -0.05;
    rig.position.y =
      Math.sin(t * 1.1) * 0.05 * (1 - open) +
      (1 - intro) * -0.6 -
      open * 0.3 +
      leave * 2.4;
    rig.scale.setScalar((0.84 + intro * 0.16) * (1 - leave * 0.85));

    // Lid: unscrews (turns), lifts, then swings off to the upper right.
    const lift = smoothstep(0, 0.6, open);
    const swing = smoothstep(0.45, 1, open);
    tub.lid.rotation.y = -lift * Math.PI * 1.25;
    tub.lid.position.y = tub.lidRest + lift * 0.45 + swing * 0.2;
    tub.lid.position.x = swing * -1.35;
    tub.lid.rotation.z = swing * -0.7;

    dust.update(puff, open);

    shadow.material.opacity = (1 - leave) * (1 - open * 0.3);
    mount.style.setProperty("--tub-fade", String(1 - smoothstep(0, 0.7, leave)));

    renderer.render(scene, camera);

    if (intro > 0 && !mount.classList.contains("is-ready")) {
      mount.classList.add("is-ready");
      hero.classList.add("has-3d");
    }

    requestAnimationFrame(frame);
  }

  resize();
  requestFrame();
}

// ---------- Model ----------

function buildTub(THREE, renderer, logo) {
  const group = new THREE.Group();
  const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);

  const plastic = new THREE.MeshPhysicalMaterial({
    color: 0x0a0a0a,
    roughness: 0.32,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
  });

  // Body: one lathe profile with a rounded heel and a short neck under the lid.
  const bodyProfile = [new THREE.Vector2(0, -1.25)];
  arc(bodyProfile, THREE, 0.9, -1.15, 0.1, -Math.PI / 2, 0, 8);
  bodyProfile.push(
    new THREE.Vector2(1.0, 0.98),
    new THREE.Vector2(0.985, 1.03),
    new THREE.Vector2(0.95, 1.06),
    new THREE.Vector2(0.92, 1.07),
  );
  group.add(new THREE.Mesh(new THREE.LatheGeometry(bodyProfile, 96), plastic));

  // Inside, seen once the lid is off: the inner wall, a rolled rim and a
  // level of vanilla powder a little below the neck.
  const innerWall = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 0.92, 0.32, 96, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6, side: THREE.BackSide }),
  );
  innerWall.position.y = 0.91;
  group.add(innerWall);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.935, 0.018, 12, 96), plastic);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 1.07;
  group.add(rim);

  const powderTexture = new THREE.CanvasTexture(drawPowder());
  powderTexture.colorSpace = THREE.SRGBColorSpace;
  const powder = new THREE.Mesh(
    new THREE.CircleGeometry(0.92, 72),
    new THREE.MeshStandardMaterial({ map: powderTexture, roughness: 1 }),
  );
  powder.rotation.x = -Math.PI / 2;
  powder.position.y = 0.78;
  group.add(powder);

  // Label: a printed wrap that sits a hair proud of the body.
  const labelTexture = new THREE.CanvasTexture(drawLabel(logo));
  labelTexture.colorSpace = THREE.SRGBColorSpace;
  labelTexture.anisotropy = anisotropy;

  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(1.004, 1.004, 1.82, 160, 1, true),
    new THREE.MeshPhysicalMaterial({
      map: labelTexture,
      roughness: 0.42,
      clearcoat: 0.45,
      clearcoatRoughness: 0.3,
    }),
  );
  label.position.y = -0.1;
  group.add(label);

  // Lid: brand red, ribbed grip band, rounded top edge, recessed panel
  // with the helmet. Built around its own centre so it can turn and tip.
  const lidRest = 1.25;
  const lid = new THREE.Group();
  lid.position.y = lidRest;

  const lidMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xc40c0c,
    roughness: 0.38,
    clearcoat: 0.5,
    clearcoatRoughness: 0.35,
    side: THREE.DoubleSide,
  });

  const lidProfile = [
    new THREE.Vector2(0.94, 1.04),
    new THREE.Vector2(1.046, 1.04),
    new THREE.Vector2(1.046, 1.43),
  ];
  arc(lidProfile, THREE, 0.996, 1.43, 0.05, 0, Math.PI / 2, 8);
  lidProfile.push(
    new THREE.Vector2(0.9, 1.48),
    new THREE.Vector2(0.88, 1.466),
    new THREE.Vector2(0, 1.466),
  );
  const lidShell = new THREE.Mesh(new THREE.LatheGeometry(lidProfile, 128), lidMaterial);
  lidShell.position.y = -lidRest;
  lid.add(lidShell);

  const ribs = new THREE.CylinderGeometry(1.046, 1.046, 0.33, 288, 1, true);
  const position = ribs.attributes.position;
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const angle = Math.atan2(x, z);
    const radius = 1.046 + 0.016 * Math.pow(0.5 + 0.5 * Math.cos(angle * 72), 0.7);
    position.setXYZ(index, Math.sin(angle) * radius, position.getY(index), Math.cos(angle) * radius);
  }
  ribs.computeVertexNormals();
  const grip = new THREE.Mesh(ribs, lidMaterial);
  grip.position.y = 1.235 - lidRest;
  lid.add(grip);

  const helmetTexture = new THREE.CanvasTexture(drawHelmet(logo));
  helmetTexture.colorSpace = THREE.SRGBColorSpace;
  helmetTexture.anisotropy = anisotropy;
  const helmet = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 64),
    new THREE.MeshPhysicalMaterial({
      map: helmetTexture,
      transparent: true,
      roughness: 0.3,
      clearcoat: 0.6,
      depthWrite: false,
    }),
  );
  helmet.rotation.x = -Math.PI / 2;
  helmet.position.y = 1.468 - lidRest;
  lid.add(helmet);

  group.add(lid);

  // Face the printed front toward the camera.
  group.rotation.y = Math.PI;
  const holder = new THREE.Group();
  holder.add(group);
  return { holder, lid, lidRest };
}

// A puff of powder from the open tub. Positions come from the scroll
// position, not the clock, so the puff rewinds when the visitor scrolls up.
function buildDust(THREE) {
  const count = 140;
  const seeds = new Float32Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * 0.8;
    seeds[index * 4] = Math.cos(angle) * radius;
    seeds[index * 4 + 1] = Math.sin(angle) * radius;
    seeds[index * 4 + 2] = 0.6 + Math.random() * 1.4; // rise speed
    seeds[index * 4 + 3] = Math.random(); // start delay
  }

  const positions = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

  const sprite = document.createElement("canvas");
  sprite.width = 64;
  sprite.height = 64;
  const ctx = sprite.getContext("2d");
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "rgba(255,248,235,1)");
  glow.addColorStop(0.4, "rgba(255,248,235,0.5)");
  glow.addColorStop(1, "rgba(255,248,235,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);

  const material = new THREE.PointsMaterial({
    size: 0.16,
    map: new THREE.CanvasTexture(sprite),
    transparent: true,
    depthWrite: false,
    opacity: 0,
    color: 0xf2ead8,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;

  function update(puff, open) {
    material.opacity = Math.sin(puff * Math.PI) * 0.75 * open;
    points.visible = material.opacity > 0.01;
    if (!points.visible) return;

    for (let index = 0; index < count; index += 1) {
      const delay = seeds[index * 4 + 3] * 0.35;
      const local = clamp((puff - delay) / (1 - delay), 0, 1);
      const spread = 1 + local * 1.6;
      positions[index * 3] = seeds[index * 4] * spread;
      positions[index * 3 + 1] = 0.85 + local * seeds[index * 4 + 2] * 1.8;
      positions[index * 3 + 2] = seeds[index * 4 + 1] * spread;
    }
    geometry.attributes.position.needsUpdate = true;
  }

  return { points, update };
}

function arc(points, THREE, cx, cy, radius, from, to, steps) {
  for (let step = 0; step <= steps; step += 1) {
    const angle = from + ((to - from) * step) / steps;
    points.push(new THREE.Vector2(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius));
  }
}

// ---------- Printed artwork ----------

const HEADING = 'Impact, "Arial Narrow Bold", "Arial Black", sans-serif';
const BODY = "Arial, Helvetica, sans-serif";

function drawLabel(logo) {
  // Width is the full wrap; height matches the label's 1.82 : 2π proportion.
  const width = 3072;
  const height = Math.round((width * 1.82) / (2 * Math.PI));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const base = ctx.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, "#141414");
  base.addColorStop(1, "#070707");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  // Fine brushed lines for texture.
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = "#ffffff";
  for (let y = 0; y < height; y += 6) ctx.fillRect(0, y, width, 1);
  ctx.globalAlpha = 1;

  // Red band near the base and a thin rule near the top, all the way round.
  const bandTop = height * 0.8;
  ctx.fillStyle = "#d90000";
  ctx.fillRect(0, bandTop, width, height * 0.12);
  ctx.fillRect(0, height * 0.06, width, 6);

  // The front panel is centred on u = 0.5.
  const cx = width / 2;

  const logoSize = height * 0.34;
  ctx.drawImage(logo, cx - logoSize / 2, height * 0.1, logoSize, logoSize);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#f0eeea";
  ctx.font = `${Math.round(height * 0.2)}px ${HEADING}`;
  ctx.fillText("IRON CULTURE", cx, height * 0.62);

  ctx.fillStyle = "#d90000";
  ctx.font = `700 ${Math.round(height * 0.052)}px ${BODY}`;
  spaced(ctx, "SUPPLEMENTS", cx, height * 0.71, height * 0.03);

  ctx.fillStyle = "#0a0a0a";
  ctx.font = `${Math.round(height * 0.07)}px ${HEADING}`;
  spaced(ctx, "FUEL YOUR NEXT LEVEL", cx, bandTop + height * 0.088, height * 0.012);

  // Side panels.
  ctx.fillStyle = "rgba(240, 238, 234, 0.55)";
  ctx.font = `700 ${Math.round(height * 0.036)}px ${BODY}`;
  for (const u of [0.22, 0.78]) {
    spaced(ctx, "IRON CULTURE GYM", width * u, height * 0.4, height * 0.012);
    spaced(ctx, "FICKSBURG · SOUTH AFRICA", width * u, height * 0.47, height * 0.012);
  }

  ctx.fillStyle = "rgba(217, 0, 0, 0.85)";
  for (const u of [0.22, 0.78]) {
    ctx.fillRect(width * u - height * 0.12, height * 0.52, height * 0.24, 4);
  }

  return canvas;
}

function drawHelmet(logo) {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#a80808";
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();

  // The helmet sits upright when the lid is seen from the front.
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(Math.PI);
  ctx.globalAlpha = 0.9;
  ctx.filter = "brightness(0.35)";
  ctx.drawImage(logo, -size * 0.32, -size * 0.32, size * 0.64, size * 0.64);
  ctx.restore();

  return canvas;
}

// Vanilla powder: a soft mound with fine grain and a darker edge.
function drawPowder() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const mound = ctx.createRadialGradient(size * 0.46, size * 0.44, 0, size / 2, size / 2, size / 2);
  mound.addColorStop(0, "#f4ecd9");
  mound.addColorStop(0.7, "#ddd1b6");
  mound.addColorStop(1, "#a99c80");
  ctx.fillStyle = mound;
  ctx.fillRect(0, 0, size, size);

  for (let index = 0; index < 9000; index += 1) {
    const shade = Math.random() > 0.5 ? 255 : 120;
    ctx.fillStyle = `rgba(${shade}, ${shade - 10}, ${shade - 30}, ${Math.random() * 0.18})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  return canvas;
}

function spaced(ctx, text, cx, y, tracking) {
  const chars = [...text];
  const widths = chars.map((char) => ctx.measureText(char).width);
  const total = widths.reduce((sum, value) => sum + value, 0) + tracking * (chars.length - 1);
  let x = cx - total / 2;
  const align = ctx.textAlign;
  ctx.textAlign = "left";
  chars.forEach((char, index) => {
    ctx.fillText(char, x, y);
    x += widths[index] + tracking;
  });
  ctx.textAlign = align;
}

// ---------- Light and ground ----------

// A small studio: a big soft key above left, a red strip to the right,
// a neutral card low left. Reflections in the clear coat come from here.
function studioEnvironment(THREE, renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x050505);

  const panel = (color, intensity, w, h, x, y, z) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }),
    );
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };

  panel(0xffffff, 3.2, 6, 3, -4, 6, 4);
  panel(0xff2a1a, 4, 1.2, 9, 6, 0, -2);
  panel(0xffffff, 0.45, 4, 2, -5, -2, 3);
  panel(0xffffff, 1.2, 1, 6, 0, 1, 8);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.04);
  pmrem.dispose();
  return target.texture;
}

function contactShadow(THREE) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(0,0,0,0.85)");
  gradient.addColorStop(0.45, "rgba(0,0,0,0.45)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 3.6),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -1.3;
  return shadow;
}

// ---------- Helpers ----------

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function smoothstep(edge0, edge1, value) {
  const x = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return x * x * (3 - 2 * x);
}

function easeOutExpo(x) {
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}
