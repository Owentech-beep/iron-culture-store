// Homepage hero: an Iron Culture tub in 3D, in front of the gym photo.
// Wide desktop only (1200px and up, where the headline leaves room). Phones, reduced motion, Save-Data, low-core devices and
// browsers without WebGL keep the photograph alone, and Three.js is never
// downloaded for them. The tub turns slowly, turns further as the hero
// scrolls away and leans a little toward a mouse pointer.

const mount = document.querySelector("[data-hero-3d]");
const hero = mount?.closest("[data-hero]");

const wide = window.matchMedia("(min-width: 1200px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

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
    console.warn("Hero 3D skipped.", error);
  });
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
  const rig = new THREE.Group();
  rig.add(tub);
  scene.add(rig, contactShadow(THREE));

  // Loop state first: the observers below can ask for a frame immediately.
  let visible = true;
  let running = false;
  let last = 0;
  const born = performance.now();

  // ---------- Sizing ----------

  function resize() {
    const { width, height } = mount.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Keep the whole tub in frame in a narrow column.
    camera.position.z = camera.aspect < 0.62 ? DISTANCE * (0.62 / camera.aspect) : DISTANCE;
    camera.updateProjectionMatrix();
    requestFrame();
  }

  new ResizeObserver(resize).observe(mount);

  // ---------- State ----------

  const state = {
    scroll: 0,
    scrollTarget: 0,
    tiltX: 0,
    tiltY: 0,
    tiltXTarget: 0,
    tiltYTarget: 0,
    spin: 0,
  };

  function readScroll() {
    const rect = hero.getBoundingClientRect();
    state.scrollTarget = clamp(-rect.top / Math.max(rect.height, 1), 0, 1);
    requestFrame();
  }

  window.addEventListener("scroll", readScroll, { passive: true });
  readScroll();

  if (finePointer.matches) {
    hero.addEventListener("pointermove", (event) => {
      const rect = hero.getBoundingClientRect();
      state.tiltYTarget = ((event.clientX - rect.left) / rect.width - 0.5) * 0.35;
      state.tiltXTarget = ((event.clientY - rect.top) / rect.height - 0.5) * 0.16;
      requestFrame();
    });

    hero.addEventListener("pointerleave", () => {
      state.tiltXTarget = 0;
      state.tiltYTarget = 0;
    });
  }

  // ---------- Loop: runs only while the hero is on screen ----------

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    requestFrame();
  }).observe(hero);

  document.addEventListener("visibilitychange", requestFrame);

  // Turn off cleanly if the viewport narrows or the user asks for less motion.
  const stop = () => {
    if (wide.matches && !reducedMotion.matches) return;
    visible = false;
    mount.classList.remove("is-ready");
    hero.classList.remove("has-3d");
  };
  wide.addEventListener("change", stop);
  reducedMotion.addEventListener("change", stop);

  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    visible = false;
    mount.remove();
    hero.classList.remove("has-3d");
  });

  function requestFrame() {
    if (running || !visible || document.hidden) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  function frame(now) {
    if (!visible || document.hidden) {
      running = false;
      return;
    }

    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    // Entrance: rises, grows and turns into place over ~1.6s.
    const intro = easeOutExpo(clamp((now - born - 250) / 1600, 0, 1));

    const ease = 1 - Math.exp(-dt * 6);
    state.scroll += (state.scrollTarget - state.scroll) * ease;
    state.tiltX += (state.tiltXTarget - state.tiltX) * ease;
    state.tiltY += (state.tiltYTarget - state.tiltY) * ease;
    state.spin += dt * 0.22;

    const t = (now - born) / 1000;

    rig.rotation.y =
      -0.2 + state.spin + state.scroll * Math.PI * 1.1 + state.tiltY +
      (1 - intro) * -1.2;
    rig.rotation.x = 0.05 + state.tiltX + state.scroll * 0.22;
    rig.rotation.z = -0.06 + state.scroll * -0.08;
    // Sinks a little as the hero leaves, like the photograph behind it.
    rig.position.y = Math.sin(t * 1.1) * 0.05 + (1 - intro) * -0.6 - state.scroll * 0.45;
    rig.scale.setScalar(0.84 + intro * 0.16);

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

  // Body: one lathe profile with a rounded heel and a short neck under the lid.
  const bodyProfile = [new THREE.Vector2(0, -1.25)];
  arc(bodyProfile, THREE, 0.9, -1.15, 0.1, -Math.PI / 2, 0, 8);
  bodyProfile.push(
    new THREE.Vector2(1.0, 0.98),
    new THREE.Vector2(0.985, 1.03),
    new THREE.Vector2(0.95, 1.06),
  );

  const body = new THREE.Mesh(
    new THREE.LatheGeometry(bodyProfile, 96),
    new THREE.MeshPhysicalMaterial({
      color: 0x0a0a0a,
      roughness: 0.32,
      clearcoat: 0.7,
      clearcoatRoughness: 0.25,
    }),
  );
  group.add(body);

  // Label: a printed wrap that sits a hair proud of the body.
  const labelTexture = new THREE.CanvasTexture(drawLabel(logo));
  labelTexture.colorSpace = THREE.SRGBColorSpace;
  labelTexture.anisotropy = anisotropy;
  labelTexture.wrapS = THREE.RepeatWrapping;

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

  // Lid: brand red, with a ribbed grip band, a rounded top edge and a
  // shallow recessed panel carrying the helmet.
  const lidMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xc40c0c,
    roughness: 0.38,
    clearcoat: 0.5,
    clearcoatRoughness: 0.35,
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
  group.add(new THREE.Mesh(new THREE.LatheGeometry(lidProfile, 128), lidMaterial));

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
  grip.position.y = 1.235;
  group.add(grip);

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
  helmet.position.y = 1.468;
  group.add(helmet);

  // Face the printed front toward the camera.
  group.rotation.y = Math.PI;
  const holder = new THREE.Group();
  holder.add(group);
  return holder;
}

function arc(points, THREE, cx, cy, radius, from, to, steps) {
  for (let step = 0; step <= steps; step += 1) {
    const angle = from + ((to - from) * step) / steps;
    points.push(new THREE.Vector2(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius));
  }
}

// ---------- Printed artwork ----------

// Camera distance: the tub fills about half the hero's height.
const DISTANCE = 10.5;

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
// a cool card low left. Reflections in the clear coat come from here.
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

function easeOutExpo(x) {
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}
