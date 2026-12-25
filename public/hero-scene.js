/* ═══════════════════════════════════════════════════════════
   Blink — a cena: a adaga de cristal da logo e as partículas em volta

   Um canvas só, fixo atrás da página, na escala 1 unidade = 1 pixel. A logo
   acompanha o lugar dela no HTML (`slot`) e os cacos passam na frente e atrás.
   Para com a aba escondida e dentro da sala (a placa de vídeo é da live), e
   se a placa não der conta, diminui e por fim desiste (volta o SVG).
   ═══════════════════════════════════════════════════════════ */

import * as T from './vendor/three.js';
import { frameWatch, particleCount, restAngle, spring } from './hero-plan.js';

const TEAL = new T.Color('#1ba3b3');
const LIVE = new T.Color('#ff5fa8');
const BONE = new T.Color('#efe9de');
const LILAC = new T.Color('#b9a8ff');
const FOV = 26;
const ENERGY = { sleepy: 0.45, open: 1, live: 1.7 };

/* ── a logo (medidas do mark.svg, com o centro em 0,0 e y pra cima) ── */

const R_OUT = 182;
const R_GROOVE = 166;
const p = (x, y) => [x - 340, 232 - y];

// Contorno da adaga inteira: o buraco no disco, igual ao da logo.
function daggerPath() {
  const path = new T.Path();
  const pts = [
    [340, 70], [358, 110], [356, 265], [408, 265], [420, 268], [424, 275], [420, 282], [408, 285],
    [352, 285], [348, 371.5], [356, 380], [340, 397], [324, 380], [332, 371.5], [328, 285],
    [272, 285], [260, 282], [256, 275], [260, 268], [272, 265], [324, 265], [322, 110],
  ].map(([x, y]) => p(x, y));
  // O SVG gira -45° e encolhe para 0,85: o contorno já sai assim.
  const a = Math.PI / 4;
  const turn = ([x, y]) => [(x * Math.cos(a) - y * Math.sin(a)) * 0.85, (x * Math.sin(a) + y * Math.cos(a)) * 0.85];
  path.setFromPoints(pts.map((q) => new T.Vector2(...turn(q))));
  path.closePath();
  return path;
}

function extrude(shape, depth, bevel) {
  const g = new T.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 96,
  });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  return g;
}

// Aro torneado, com as quinas arredondadas e sem emenda na volta.
function band(outer, inner, depth, bevel) {
  const [h, b] = [depth / 2, bevel];
  const pts = [];
  for (const [x, y, from] of [[outer - b, h - b, 0], [inner + b, h - b, 1], [inner + b, -h + b, 2], [outer - b, -h + b, 3]]) {
    for (let i = 0; i <= 4; i++) {
      const t = (from + i / 4) * Math.PI / 2;
      pts.push(new T.Vector2(x + Math.cos(t) * b, y + Math.sin(t) * b));
    }
  }
  pts.push(pts[0].clone());
  return new T.LatheGeometry(pts.reverse(), 128).rotateX(Math.PI / 2);
}

// O disco é plano, então refletiria uma cor só. Isto inclina a luz como se ele
// fosse levemente abaulado e escovado em círculos, sem gastar polígono.
function domed(material) {
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot, vOut; varying float vFlat;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSpot = position; vOut = normalMatrix * vec3(position.xy / 182., 0.); vFlat = step(.9, abs(normal.z));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot, vOut; varying float vFlat;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float brush = sin(length(vSpot.xy) * .55);
        normal = normalize(normal + vOut * (.42 + brush * .02) * vFlat);`);
  };
  return material;
}

// Peça lapidada: contorno em z=0 e uma crista no meio, dos dois lados. Cada
// triângulo tem a própria normal, então a luz quebra em faces.
function faceted(outline, ridge, h) {
  const pos = [];
  for (const side of [1, -1]) {
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length;
      const [a, b] = [outline[i], outline[j]];
      const [ra, rb] = [ridge[i], ridge[j]];
      const tri = (...v) => pos.push(...(side > 0 ? v : [v[0], v[2], v[1]]).flat());
      tri([...a, 0], [...b, 0], [...rb, h * side]);
      if (ra !== rb) tri([...a, 0], [...rb, h * side], [...ra, h * side]);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function buildLogo() {
  const root = new T.Group();
  const enamel = domed(new T.MeshStandardMaterial({ color: TEAL, metalness: 0.5, roughness: 0.3 }));
  const dark = new T.MeshStandardMaterial({ color: '#0c1a1d', metalness: 0.8, roughness: 0.35 });
  const crystal = new T.MeshStandardMaterial({ color: '#dff6f7', metalness: 0.35, roughness: 0.08, flatShading: true, emissive: TEAL, emissiveIntensity: 0.16 });
  const steel = new T.MeshStandardMaterial({ color: BONE, metalness: 0.75, roughness: 0.3, flatShading: true });
  const gem = new T.MeshStandardMaterial({ color: TEAL, emissive: TEAL, emissiveIntensity: 1.5, roughness: 0.1, flatShading: true });

  const face = new T.Shape().absarc(0, 0, R_GROOVE - 4, 0, Math.PI * 2);
  face.holes.push(daggerPath());
  const disc = new T.Group();
  disc.add(new T.Mesh(extrude(face, 30, 4), enamel));
  disc.add(new T.Mesh(band(R_GROOVE + 1, R_GROOVE - 7, 18, 1), dark));

  const ring = new T.Mesh(band(R_OUT, R_GROOVE + 3, 30, 5), enamel);

  const dagger = new T.Group();
  const add = (geo, mat) => { const m = new T.Mesh(geo, mat); dagger.add(m); return m; };
  const tip = p(340, 80);
  const [hi, lo] = [p(340, 116), p(340, 266)];
  add(faceted([tip, p(326, 113), p(327.5, 266), p(352.5, 266), p(354, 113)], [hi, hi, lo, lo, hi], 17), crystal);
  add(faceted([p(284, 267.5), p(275, 275), p(284, 282.5), p(396, 282.5), p(405, 275), p(396, 267.5)],
    [p(300, 275), p(300, 275), p(300, 275), p(380, 275), p(380, 275), p(380, 275)], 21), steel);
  for (const x of [266, 414]) add(new T.OctahedronGeometry(9.5, 1).translate(...p(x, 275), 0), steel);
  add(new T.CylinderGeometry(9.5, 7.5, 76, 8).translate(...p(340, 325), 0), dark);
  for (let i = 0; i < 5; i++) add(new T.CylinderGeometry(10.4 - i * 0.4, 10.4 - i * 0.4, 3.2, 8).translate(...p(340, 296 + i * 14), 0), steel);
  add(new T.OctahedronGeometry(14, 0).translate(...p(340, 380), 0), crystal);
  for (const z of [20, -20]) add(new T.OctahedronGeometry(8, 0).translate(...p(340, 275), z), gem);
  dagger.rotation.z = Math.PI / 4;
  dagger.scale.setScalar(0.85);

  root.add(disc, ring, dagger);
  return { root, disc, ring, dagger, enamel, crystal, gem };
}

// Estúdio de luz: painéis claros num quarto escuro, só pro metal ter o que
// refletir. Vira um mapa de reflexo uma vez e é descartado.
function studio(renderer) {
  const room = new T.Scene();
  const panel = (color, power, w, h, pos) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  room.add(new T.Mesh(new T.SphereGeometry(20, 16, 12), new T.MeshBasicMaterial({ color: '#2a5059', side: T.BackSide })));
  panel('#ffffff', 9, 7, 3, [-3, 9, 6]);
  panel('#d8fbff', 5, 2, 9, [-10, 1, 3]);
  panel('#1ba3b3', 6, 3, 8, [10, -1, 2]);
  panel('#b9a8ff', 4, 8, 2, [2, -9, 4]);
  panel('#ffffff', 5, 3, 3, [5, 4, -9]);
  const pmrem = new T.PMREMGenerator(renderer);
  const env = pmrem.fromScene(room, 0.03).texture;
  pmrem.dispose();
  room.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return env;
}

/* ── partículas: a placa de vídeo faz a conta toda, a página só muda o relógio ── */

const DUST_VERT = `
  attribute vec4 seed;
  uniform float uTime, uDpr, uPulse;
  uniform vec2 uView, uMouse;
  uniform vec3 uLogo;
  varying float vGlow, vTint;
  void main() {
    vec3 box = vec3(uView * 1.5, 900.);
    vec3 q = position * box;
    q.y += uTime * (6. + seed.x * 16.);
    q.x += sin(uTime * .22 + seed.y * 6.3) * 26.;
    q = mod(q + box * .5, box) - box * .5;
    q.z -= 180.;
    // o mouse abre caminho
    vec2 d = q.xy - uMouse;
    float near = exp(-dot(d, d) / 16000.);
    q.xy += normalize(d + .001) * near * 46.;
    // onda que sai da logo
    vec2 l = q.xy - uLogo.xy;
    float r = length(l);
    float wave = exp(-pow((r - uPulse * 1100.) / 90., 2.)) * (1. - uPulse) * step(.001, uPulse);
    q.xy += l / max(r, 1.) * wave * 60.;
    vec4 mv = modelViewMatrix * vec4(q, 1.);
    float depth = smoothstep(-640., 260., q.z);
    float edge = smoothstep(.5, .4, abs(q.y / box.y));
    vGlow = (.22 + .78 * depth) * edge * (.55 + .45 * sin(uTime * (.5 + seed.z) + seed.w * 6.3)) + wave * .8 + near * .35;
    vTint = seed.y;
    gl_Position = projectionMatrix * mv;
    // uma em cada vinte é grande e desfocada, perto da câmera
    float big = step(.95, seed.w);
    vGlow *= 1. - big * .72;
    gl_PointSize = (2.4 + seed.z * seed.z * 5. + big * 16. + wave * 4.) * uDpr * (.55 + depth);
  }`;
const DUST_FRAG = `
  uniform vec3 uMain, uBone, uLilac;
  varying float vGlow, vTint;
  void main() {
    float d = length(gl_PointCoord - .5) * 2.;
    float a = smoothstep(1., .1, d);
    vec3 c = vTint < .55 ? uMain : vTint < .86 ? uBone : uLilac;
    gl_FragColor = vec4(c, a * a * vGlow);
    #include <colorspace_fragment>
  }`;

const GLOW_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const GLOW_FRAG = `
  uniform vec3 uMain; uniform float uPower; varying vec2 vUv;
  void main() {
    float d = length(vUv - .5) * 2.;
    float a = pow(max(0., 1. - d), 2.4) * uPower;
    // ruído de 1/255: sem ele o degradê escuro aparece em faixas
    a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
    gl_FragColor = vec4(uMain, a);
    #include <colorspace_fragment>
  }`;

function dustGeometry(count) {
  const g = new T.BufferGeometry();
  const rnd = (n) => Float32Array.from({ length: count * n }, Math.random);
  g.setAttribute('position', new T.BufferAttribute(rnd(3), 3));
  g.setAttribute('seed', new T.BufferAttribute(rnd(4), 4));
  return g;
}

/* ── cena ── */

export function createScene(slot, { onFail }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'scene';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
  if (!gl) return null; // sem placa de vídeo: fica o SVG

  const renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = T.NeutralToneMapping;
  const scene = new T.Scene();
  scene.environment = studio(renderer);
  const camera = new T.PerspectiveCamera(FOV, 1, 50, 6000);

  const logo = buildLogo();
  const place = new T.Group();
  place.add(logo.root);
  scene.add(place);
  const key = new T.DirectionalLight('#ffffff', 2.6);
  key.position.set(-300, 500, 700);
  scene.add(key);

  const main = TEAL.clone();
  const uniforms = {
    uTime: { value: 40 }, uDpr: { value: 1 }, uPulse: { value: 0 },
    uView: { value: new T.Vector2(1, 1) }, uMouse: { value: new T.Vector2(1e5, 1e5) }, uLogo: { value: new T.Vector3() },
    uMain: { value: main }, uBone: { value: BONE }, uLilac: { value: LILAC }, uPower: { value: 0.3 },
  };
  const layer = { uniforms, transparent: true, depthWrite: false, blending: T.AdditiveBlending };
  let count = particleCount(innerWidth);
  const dust = new T.Points(dustGeometry(count), new T.ShaderMaterial({ ...layer, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG }));
  dust.frustumCulled = false;
  const glow = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ ...layer, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG }));
  glow.renderOrder = -1;
  scene.add(dust, glow);

  // Cacos do cristal girando em volta da logo.
  const shards = Array.from({ length: 16 }, (_, i) => ({
    a: (i / 16) * Math.PI * 2 + Math.random() * 0.3,
    r: 1.12 + Math.random() * 0.2,
    tilt: (Math.random() - 0.5) * 1.1,
    size: 0.014 + Math.random() ** 2 * 0.04,
    speed: 0.05 + Math.random() * 0.09,
    spin: Math.random() * 6,
  }));
  const shardMesh = new T.InstancedMesh(new T.OctahedronGeometry(1, 0).scale(0.55, 1.5, 0.4), logo.crystal, shards.length);
  shardMesh.frustumCulled = false;
  scene.add(shardMesh);
  const dummy = new T.Object3D();

  /* ── estado ── */
  let mood = 'open';
  let energy = 1;
  let pulse = 0;
  let raf = 0;
  let before = 0;
  let size = 1;
  let tier = 0;
  let dead = false;
  let clock = 0;
  let turns = 0;
  const yaw = spring(-1.9, { stiffness: 34, damping: 7.5 });
  const pitch = spring(0.7, { stiffness: 46, damping: 9 });
  const gimbal = spring(-Math.PI, { stiffness: 26, damping: 7 });
  const grow = spring(0.4, { stiffness: 70, damping: 11 });
  const mouse = { x: 0, y: 0, px: 1e5, py: 1e5 };
  let drag = null;
  const slow = frameWatch();

  function resize() {
    const dpr = tier > 0 ? 1 : Math.min(devicePixelRatio || 1, 1.75);
    const [w, h] = [document.documentElement.clientWidth, innerHeight];
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = h / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.updateProjectionMatrix();
    uniforms.uView.value.set(w, h);
    uniforms.uDpr.value = dpr;
  }

  function follow() {
    const r = slot.getBoundingClientRect();
    place.visible = r.width > 0;
    shardMesh.visible = glow.visible = place.visible;
    if (!r.width) return;
    size = r.width;
    place.position.set(r.left + r.width / 2 - uniforms.uView.value.x / 2, uniforms.uView.value.y / 2 - r.top - r.height / 2, 0);
    uniforms.uLogo.value.copy(place.position);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const ms = now - before;
    if (ms < 12) return; // tela de 144 Hz não precisa de 144 quadros aqui
    before = now;
    const dt = Math.min(ms / 1000, 0.1);
    if (slow(ms) && !degrade()) return;

    clock += dt;
    energy += (ENERGY[mood] - energy) * Math.min(1, dt * 2);
    uniforms.uTime.value += dt * energy;
    main.lerp(mood === 'live' ? LIVE : TEAL, Math.min(1, dt * 3));
    logo.enamel.color.copy(main);
    logo.gem.color.copy(main);
    logo.gem.emissive.copy(main);
    logo.crystal.emissive.copy(main);
    logo.gem.emissiveIntensity = 1.3 + Math.sin(clock * 2.2) * 0.4 * energy;

    follow();
    const idle = drag ? 0 : 1;
    yaw.step(turns + idle * (Math.sin(clock * 0.55) * 0.3 + mouse.x * 0.42), dt);
    pitch.step(idle * (Math.sin(clock * 0.4) * 0.08 + mouse.y * 0.3) + (drag?.pitch ?? 0), dt);
    // O aro é um giroscópio: roda em outro eixo e termina alinhado com o disco.
    gimbal.step(restAngle(turns), dt);
    logo.root.rotation.set(pitch.value, yaw.value, 0);
    logo.ring.rotation.x = gimbal.value;
    logo.dagger.position.z = Math.min(40, Math.abs(yaw.speed) * 3);
    place.scale.setScalar((size / (R_OUT * 2)) * grow.step(1, dt));
    place.position.y += Math.sin(clock * 0.9) * size * 0.012;

    glow.position.set(place.position.x, place.position.y, -160);
    glow.scale.setScalar(size * 3.4);
    uniforms.uPower.value = 0.2 + (mood === 'live' ? 0.1 : 0) + pulse * (1 - pulse) * 0.5;
    if (pulse) { pulse += dt / 1.5; if (pulse >= 1) pulse = 0; }
    uniforms.uPulse.value = pulse;
    uniforms.uMouse.value.set(mouse.px - uniforms.uView.value.x / 2, uniforms.uView.value.y / 2 - mouse.py);

    shards.forEach((s, i) => {
      const a = s.a + uniforms.uTime.value * s.speed;
      const r = (size / 2) * s.r * (1 + Math.sin(pulse * Math.PI) * 0.35);
      dummy.position.set(place.position.x + Math.cos(a) * r, place.position.y + Math.sin(a) * r * 0.92, Math.sin(a * 2 + s.spin) * size * 0.35 * Math.cos(s.tilt));
      dummy.rotation.set(clock * s.speed * 5 + s.spin, clock * s.speed * 7, s.tilt);
      dummy.scale.setScalar(size * s.size);
      dummy.updateMatrix();
      shardMesh.setMatrixAt(i, dummy.matrix);
    });
    shardMesh.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
  }

  // Placa sem fôlego: menos pixels, depois menos partículas, depois desiste.
  function degrade() {
    tier++;
    if (tier === 1) { resize(); return true; }
    if (tier === 2) { count = Math.round(count / 3); dust.geometry.setDrawRange(0, count); return true; }
    quit();
    return false;
  }

  function quit() {
    if (dead) return;
    dead = true;
    stop();
    watcher.disconnect();
    canvas.remove();
    slot.classList.remove('is-3d');
    document.body.classList.remove('has-scene');
    renderer.dispose();
    renderer.forceContextLoss();
    onFail();
  }

  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  // Aba escondida ou sala aberta: nem um quadro.
  function sync() {
    const on = !dead && !document.hidden && !document.body.classList.contains('in-room');
    canvas.hidden = document.body.classList.contains('in-room');
    if (on && !raf) { before = performance.now(); raf = requestAnimationFrame(frame); }
    if (!on) stop();
  }
  const watcher = new MutationObserver(sync);
  watcher.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', sync);
  addEventListener('resize', () => { if (!dead) resize(); });
  canvas.addEventListener('webglcontextlost', quit);

  /* ── mouse e dedo ── */
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      mouse.x = (e.clientX / innerWidth) * 2 - 1;
      mouse.y = (e.clientY / innerHeight) * 2 - 1;
      mouse.px = e.clientX;
      mouse.py = e.clientY;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x;
    drag.moved += Math.abs(dx);
    turns += dx * 0.012;
    drag.speed = dx * 0.012;
    drag.pitch = Math.max(-0.8, Math.min(0.8, (e.clientY - drag.y0) * 0.006));
    drag.x = e.clientX;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { mouse.px = mouse.py = 1e5; mouse.x = mouse.y = 0; });
  slot.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y0: e.clientY, moved: 0, speed: 0, pitch: 0 };
    slot.classList.add('grabbing');
  });
  const release = () => {
    if (!drag) return;
    const { moved, speed } = drag;
    drag = null;
    slot.classList.remove('grabbing');
    if (moved < 6) spin(); else turns = restAngle(turns + speed * 14); // solta e segue no embalo
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);

  function spin() {
    turns = restAngle(turns) + Math.PI * 2;
    pulse = 0.001;
  }

  resize();
  document.body.prepend(canvas);
  document.body.classList.add('has-scene');
  slot.classList.add('is-3d');
  sync();

  return {
    spin,
    set(next) {
      if (next === 'live' && mood !== 'live') spin();
      mood = next;
    },
  };
}
