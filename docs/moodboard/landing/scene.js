// The hero scene: a moonlit beach at night, rendered live with three.js.
//
// The sea rolls in and breaks on a shoreline that moves with the swash. Up the beach, the wrack line (the dark band a
// tide leaves) runs along the wet sand. Each recorded run lies on it as a glowing bead in its use's colour. The scene
// is greyscale on purpose, so the only colour comes from the beads, the brand's "pops".
//
// The shoreline, the sand and the wrack line are one analytic function shared by the shaders and by JavaScript. That
// is how the beads sit exactly on the sand and the HTML pins and Pip know where to stand.

export const SHORE = { a: -0.9, b: -0.32 }; // shoreline z = a + b*x: the beach reaches further out on the right
export const sandY = (x, z) => (z - (SHORE.a + SHORE.b * x)) * 0.09 + 0.025 * Math.sin(x * 0.8 + z * 0.35) + 0.012 * Math.sin(x * 2.3 - z * 1.4);
export const wrackZ = (x) => SHORE.a + SHORE.b * x + 1.25 + 0.18 * Math.sin(x * 0.9) + 0.07 * Math.sin(x * 2.7 + 1);

const COMMON = /* glsl */ `
  uniform float uTime; uniform float uTide; uniform vec3 uMoon;
  #define SH_A ${SHORE.a.toFixed(3)}
  #define SH_B ${SHORE.b.toFixed(3)}
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
  float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= .5; } return v; }
  float shoreZ(float x) { return SH_A + SH_B * x; }
  float sandY(vec2 p) { return (p.y - shoreZ(p.x)) * .09 + .025 * sin(p.x * .8 + p.y * .35) + .012 * sin(p.x * 2.3 - p.y * 1.4); }
  float wrackZ(float x) { return shoreZ(x) + 1.25 + .18 * sin(x * .9) + .07 * sin(x * 2.7 + 1.); }
  vec3 HOR = vec3(.30, .325, .36); vec3 ZEN = vec3(.035, .043, .055);
  vec3 sky(vec3 d) {
    float y = max(d.y, 0.);
    vec3 c = mix(HOR, ZEN, pow(smoothstep(0., .55, y), .6));
    vec2 uv = d.xz / (d.y + .14);
    float cl = fbm(uv * 1.3 + vec2(uTime * .008, 0.));
    c = mix(c, c * 1.5 + .025, smoothstep(.5, .85, cl) * smoothstep(.0, .3, y) * .55);
    float m = max(dot(d, uMoon), 0.);
    c += vec3(.86, .9, .95) * (pow(m, 12.) * .09 + pow(m, 260.) * .3);
    float disc = smoothstep(.99955, .99968, m);
    float crater = fbm(d.xy * 900.) * .12;
    c = mix(c, vec3(.97, .975, 1.) - crater, disc);
    return d.y < 0. ? HOR * .82 : c;
  }
  vec3 fogged(vec3 c, vec3 wp) { float d = length(wp - cameraPosition); return mix(c, HOR * .86, 1. - exp(-d * .018)); }
`;

const WAVES = /* glsl */ `
  // Swell rolling toward the beach (+z), damped as it reaches shallow water, plus a run-up that moves the shoreline.
  float waveH(vec2 p, float t, out vec2 g) {
    vec2 d1 = normalize(vec2(.12, 1.)), d2 = normalize(vec2(-.35, 1.)), d3 = normalize(vec2(.45, 1.)), d4 = normalize(vec2(-.1, 1.));
    float a1 = .07, a2 = .04, a3 = .022, a4 = .011, k1 = .85, k2 = 1.6, k3 = 3.1, k4 = 6.3;
    float p1 = dot(d1, p) * k1 - t * 1.05, p2 = dot(d2, p) * k2 - t * 1.5, p3 = dot(d3, p) * k3 - t * 2.3, p4 = dot(d4, p) * k4 - t * 3.4;
    float h = a1 * sin(p1) + a2 * sin(p2) + a3 * sin(p3) + a4 * sin(p4);
    g = a1 * k1 * d1 * cos(p1) + a2 * k2 * d2 * cos(p2) + a3 * k3 * d3 * cos(p3) + a4 * k4 * d4 * cos(p4);
    return h;
  }
  float runUp(vec2 p, float t) { float s = p.y - shoreZ(p.x); return .045 * pow(max(sin(t * .85 - s * 1.9), 0.), 3.) * smoothstep(-6., 0., s); }
`;

// three.js is the vendored minimal build (../vendor/three, 16 classes, about 132 KB gzip). landing.js imports this module
// only after first paint, once the hero is on screen and the browser is idle, and never with ?scene=0, Calm water,
// reduced motion, Save-Data or no WebGL (skill pages.md, "Hero scene spec").
export async function startScene({ canvas, beads, onFrame, placeAt }) {
  let THREE;
  try { THREE = await import("../vendor/three/three.min.js"); } catch { return null; }
  let renderer;
  // "default", not "high-performance": a decorative hero shouldn't wake a laptop's discrete GPU. DPR 1 on phones (audit F-17).
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "default" }); } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia("(max-width: 860px)").matches ? 1 : 1.75));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 500);
  const base = { pos: new THREE.Vector3(0.2, 1.35, 6.2), look: new THREE.Vector3(-0.2, 0.32, -12) };
  const moon = new THREE.Vector3(0.22, 0.2, -1).normalize(); // top right of the headline, left of the panel
  const uniforms = { uTime: { value: 0 }, uTide: { value: 0 }, uMoon: { value: moon } };

  // Sky dome
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: `varying vec3 vW; void main() { vW = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
    fragmentShader: `${COMMON} varying vec3 vW; void main() { gl_FragColor = vec4(sky(normalize(vW - cameraPosition)), 1.); }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // Sand, with the wrack line drawn into it
  const sandGeo = new THREE.PlaneGeometry(140, 70, 420, 260); sandGeo.rotateX(-Math.PI / 2); sandGeo.translate(0, 0, -20);
  scene.add(new THREE.Mesh(sandGeo, new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `${COMMON} varying vec3 vW; void main() { vec3 p = position; p.y = sandY(p.xz); vW = (modelMatrix * vec4(p, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
    fragmentShader: `${COMMON} varying vec3 vW;
      void main() {
        vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); if (N.y < 0.) N = -N;
        float wet = 1. - smoothstep(0., .2, vW.y - uTide);
        float grain = noise(vW.xz * 46.) * .05 + fbm(vW.xz * 2.6) * .07;
        vec3 col = mix(vec3(.15, .15, .155), vec3(.06, .065, .07), wet) + grain - .05;
        col *= max(dot(N, uMoon), 0.) * .5 + .5;
        vec3 V = normalize(cameraPosition - vW), R = reflect(-V, N);
        col += sky(R) * wet * .22 + vec3(.85, .9, .95) * pow(max(dot(R, uMoon), 0.), 90.) * wet * .9;
        float d = abs(vW.z - wrackZ(vW.x) + (fbm(vW.xz * 3.5) - .5) * .16);
        float band = (1. - smoothstep(.012, .075, d)) * smoothstep(.32, .62, fbm(vW.xz * vec2(9., 15.)));
        float fringe = (1. - smoothstep(.0, .22, d)) * .25;
        col = mix(col, vec3(.02), clamp(band * .95 + fringe * (1. - band), 0., 1.));
        gl_FragColor = vec4(fogged(col, vW), 1.);
      }`,
  })));

  // Sea
  const seaGeo = new THREE.PlaneGeometry(220, 170, 360, 300); seaGeo.rotateX(-Math.PI / 2); seaGeo.translate(0, 0, -75);
  scene.add(new THREE.Mesh(seaGeo, new THREE.ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: `${COMMON} ${WAVES} varying vec3 vW; varying vec3 vN; varying float vH; varying float vSand;
      void main() {
        vec2 p = position.xz; vec2 g;
        float h = waveH(p, uTime, g);
        float depth0 = uTide - sandY(p);
        float att = clamp(depth0 / .55, .12, 1.);
        vec3 w = vec3(p.x, uTide + runUp(p, uTime) + h * att, p.y);
        vN = normalize(vec3(-g.x * att, 1., -g.y * att));
        vH = h; vSand = sandY(p);
        vW = (modelMatrix * vec4(w, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
      }`,
    fragmentShader: `${COMMON} varying vec3 vW; varying vec3 vN; varying float vH; varying float vSand;
      void main() {
        float depth = vW.y - vSand;
        if (depth < 0.) discard;
        float dist = length(cameraPosition - vW);
        vec2 rp = vW.xz * 7.;
        vec3 N = normalize(vN + vec3(noise(rp + uTime * .9) - .5, 0., noise(rp.yx - uTime * .8) - .5) * .22 * smoothstep(28., 0., dist));
        vec3 V = normalize(cameraPosition - vW), R = reflect(-V, N); R.y = abs(R.y);
        float fres = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 col = mix(vec3(.012, .016, .022), sky(R), fres);
        float m = max(dot(R, uMoon), 0.);
        col += vec3(.9, .93, .97) * (pow(m, 600.) * 4. + pow(m, 60.) * .22);
        // Foam: the swash at the edge, and breaking lines just offshore.
        float s = vW.z - shoreZ(vW.x);
        float edge = 1. - smoothstep(0., .045, depth);
        float lines = smoothstep(.72, 1., sin(s * 2.1 - uTime * .85 + fbm(vW.xz * 1.5) * 2.) * .5 + .5) * smoothstep(-5., -.3, s) * (1. - smoothstep(-.3, .4, s) * .3);
        float foam = max(edge, lines * .7) * smoothstep(.25, .7, fbm(vW.xz * vec2(5., 8.) + uTime * .15));
        col = mix(col, vec3(.78, .81, .84), clamp(foam, 0., 1.) * .85);
        float a = smoothstep(0., .012, depth);
        gl_FragColor = vec4(fogged(col, vW), a);
      }`,
  })));

  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  canvas.parentElement.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.tx = (e.clientX - r.left) / r.width - 0.5; mouse.ty = (e.clientY - r.top) / r.height - 0.5;
  });
  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.fov = w / h < 1 ? 58 : 42; // portrait screens need a wider lens to keep the beach in frame
    camera.updateProjectionMatrix();
  };
  resize(); addEventListener("resize", resize);
  camera.position.copy(base.pos); camera.lookAt(base.look); camera.updateMatrixWorld();

  const v = new THREE.Vector3();
  // Solve, along the wrack line, for the world x that lands at a given fraction of the frame's width.
  const xAt = (f) => {
    let lo = -14, hi = 14;
    for (let i = 0; i < 48; i++) {
      const m = (lo + hi) / 2; v.set(m, sandY(m, wrackZ(m)), wrackZ(m)).project(camera);
      if ((v.x * 0.5 + 0.5) < f) lo = m; else hi = m;
    }
    return (lo + hi) / 2;
  };
  if (placeAt) beads.forEach((b, i) => (b.x = xAt(placeAt[i])));
  // The beads: a small bright core plus an additive glow, each in its run's colour.
  const glowTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.18, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)"); // tokens-allow: a white luminance mask for the additive glow sprite, not a UI colour
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const beadObjs = beads.map((b) => {
    const pos = new THREE.Vector3(b.x, sandY(b.x, wrackZ(b.x)) + 0.03, wrackZ(b.x));
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(b.color).lerp(new THREE.Color(1, 1, 1), 0.35) }));
    core.position.copy(pos);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(b.color), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.position.copy(pos); glow.scale.setScalar(0.5);
    scene.add(core, glow);
    return { ...b, pos, core, glow };
  });

  const project = (p) => { v.copy(p).project(camera); return { x: (v.x * 0.5 + 0.5) * canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * canvas.clientHeight, behind: v.z > 1 }; };
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);
  const t0 = performance.now();
  const frame = () => {
    const t = (performance.now() - t0) / 1000;
    uniforms.uTime.value = 40 + t; uniforms.uTide.value = 0.03 * Math.sin(t * 0.22);
    mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04;
    camera.position.set(base.pos.x + mouse.x * 0.45 + Math.sin(t * 0.07) * 0.08, base.pos.y - mouse.y * 0.18, base.pos.z);
    camera.lookAt(base.look.x + mouse.x * 0.8, base.look.y, base.look.z);
    beadObjs.forEach((b, i) => { const s = 0.46 + 0.07 * Math.sin(t * 1.6 + i * 1.3); b.glow.scale.setScalar(b.hot ? s * 1.6 : s); });
    renderer.render(scene, camera);
    onFrame?.({ t, project, beads: beadObjs, camera });
  };
  // Where the browser has KHR_parallel_shader_compile, compile the shaders off the main thread before the first frame.
  // Elsewhere the first render compiles them, as before.
  if (renderer.extensions.has("KHR_parallel_shader_compile")) { try { await renderer.compileAsync(scene, camera); } catch { /* the first render compiles */ } }
  let playing = false;
  const play = () => { if (playing) return; playing = true; renderer.setAnimationLoop(() => visible && frame()); };
  // Paused (Calm water or reduced motion switched on while the scene runs): the last frame stays as a still image.
  const pause = () => { playing = false; renderer.setAnimationLoop(null); frame(); };
  addEventListener("resize", () => { if (!playing) frame(); });
  // Nothing is drawn until the caller calls play(), or pause() for a single still frame.
  return { beads: beadObjs, project, frame, play, pause, setHot: (id) => beadObjs.forEach((b) => (b.hot = b.id === id)) };
}
