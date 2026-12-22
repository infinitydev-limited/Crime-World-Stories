(() => {
'use strict';
const $ = id => document.getElementById(id);
if (!window.THREE) { $('error').hidden = false; return; }

/* ========== 1. DASAR ========== */
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true }); }
catch (e) { $('error').hidden = false; return; }
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc9ee);
scene.fog = new THREE.Fog(0x9fc9ee, 130, 460);
const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 900);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
scene.add(new THREE.HemisphereLight(0xdcecff, 0x55603f, 0.62));
const sun = new THREE.DirectionalLight(0xfff0d0, 0.62);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, far: 260 });
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);

// Acak dengan benih tetap, supaya peta selalu sama untuk semua pemain
let seed = 7;
const rand = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
const pick = arr => arr[Math.floor(rand(0, arr.length))];
const mat = (color, extra) => new THREE.MeshLambertMaterial(Object.assign({ color }, extra));

/* ========== 2. TABRAKAN ========== */
const CELL = 30, grid = new Map();
function addCollider(c) {
  const [x0, x1, z0, z1] = c.r !== undefined ? [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r] : [c.x0, c.x1, c.z0, c.z1];
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = i + ',' + j;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(c);
    }
}
const nearby = (x, z) => grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || [];
const solid = (x, z, w, d, h) => addCollider({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, h });

// Dorong lingkaran (pos, radius) keluar dari benda padat. true jika menabrak.
function pushOut(pos, radius) {
  let hit = false;
  for (const c of nearby(pos.x, pos.z)) {
    let dx, dz, min;
    if (c.r !== undefined) { dx = pos.x - c.x; dz = pos.z - c.z; min = c.r + radius; }
    else {
      const nx = Math.max(c.x0, Math.min(pos.x, c.x1)), nz = Math.max(c.z0, Math.min(pos.z, c.z1));
      dx = pos.x - nx; dz = pos.z - nz; min = radius;
      if (dx === 0 && dz === 0) { // pusat berada di dalam kotak
        const e = [pos.x - c.x0, c.x1 - pos.x, pos.z - c.z0, c.z1 - pos.z];
        const m = e.indexOf(Math.min(...e));
        if (m === 0) pos.x = c.x0 - radius; else if (m === 1) pos.x = c.x1 + radius;
        else if (m === 2) pos.z = c.z0 - radius; else pos.z = c.z1 + radius;
        hit = true; continue;
      }
    }
    const d = Math.hypot(dx, dz);
    if (d < min && d > 1e-6) { pos.x += dx / d * (min - d); pos.z += dz / d * (min - d); hit = true; }
  }
  pos.x = Math.max(-298, Math.min(298, pos.x));
  pos.z = Math.max(-298, Math.min(298, pos.z));
  return hit;
}

/* ========== 3. GEOMETRI STATIS (digabung agar ringan) ========== */
const batches = new Map();
function put(geometry, material, x, y, z, ry = 0, uvScale) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  if (uvScale) {
    const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const u = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
      uv.setXY(i, u / uvScale, p.getY(i) / uvScale);
    }
  }
  g.rotateY(ry); g.translate(x, y, z);
  if (!batches.has(material)) batches.set(material, []);
  batches.get(material).push(g);
}
const box = (w, h, d, material, x, y, z, ry, uvScale) =>
  put(new THREE.BoxGeometry(w, h, d), material, x, y, z, ry, uvScale);
const cyl = (rt, rb, h, material, x, y, z, seg = 14) =>
  put(new THREE.CylinderGeometry(rt, rb, h, seg), material, x, y, z);
function flush() {
  for (const [material, list] of batches) {
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const total = list.reduce((s, g) => s + g.attributes[name].array.length, 0);
      const arr = new Float32Array(total);
      let off = 0;
      for (const g of list) { arr.set(g.attributes[name].array, off); off += g.attributes[name].array.length; }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    const mesh = new THREE.Mesh(out, material);
    mesh.castShadow = !material.userData.flat;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
const flat = c => { const m = mat(c); m.userData.flat = true; return m; };
const M = {
  grass: flat(0x6f9e4c), forestFloor: flat(0x4f7a3a), cityFloor: flat(0xb3b0a6), indFloor: flat(0x8d8578),
  road: flat(0x34383f), walk: flat(0xc9c6bd), line: flat(0xf1f1ea), yellow: flat(0xf2bd2b),
  bank: mat(0x8a7a62), bridge: mat(0x9a9da3), red: mat(0xc0442f), white: mat(0xe8e6df),
  metal: mat(0x9fb0ba), roof: mat(0x5b5f68), rust: mat(0xa5623a), dark: mat(0x2c2f36),
  blue: mat(0x2f6f9f), green: mat(0x3f8a5c), wood: mat(0x6b4a2f), lamp: mat(0xfff2b0, { emissive: 0x665520 })
};

/* ========== 4. PETA ========== */
const RIVER = { x0: 40, x1: 80 }, BRIDGES = [-120, 120];
const ROADS = []; // [x1, z1, x2, z2]
for (const x of [-240, -160, -80, 0, 140, 240]) ROADS.push([x, -240, x, 240]);
for (const z of [-240, 0, 240]) ROADS.push([-240, z, 0, z]);
ROADS.push([-240, -120, 240, -120], [-240, 120, 240, 120], [140, 0, 240, 0], [140, -240, 240, -240], [140, 240, 240, 240]);

const plane = (x0, x1, z0, z1, material, y) => box(x1 - x0, 0.1, z1 - z0, material, (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2);
plane(-300, RIVER.x0, -300, 300, M.cityFloor, 0);
plane(RIVER.x1, 300, -300, 0, M.indFloor, 0);
plane(RIVER.x1, 300, 0, 300, M.forestFloor, 0);

// Sungai
const water = new THREE.Mesh(new THREE.PlaneGeometry(40, 600, 16, 240), mat(0x2b86b8, { transparent: true, opacity: 0.9 }));
water.rotation.x = -Math.PI / 2; water.position.set(60, -2.4, 0); scene.add(water);
box(40, 0.2, 600, M.bank, 60, -5, 0);
box(1, 5, 600, M.bank, RIVER.x0 - 0.5, -2.56, 0);
box(1, 5, 600, M.bank, RIVER.x1 + 0.5, -2.56, 0);
// Penghalang tepi sungai, terbuka hanya di jembatan
let last = -300;
for (const bz of [...BRIDGES, 309]) {
  addCollider({ x0: RIVER.x0, x1: RIVER.x1, z0: last, z1: bz - 9, h: 0 });
  last = bz + 9;
}
for (let z = -296; z < 300; z += 4)
  if (BRIDGES.every(b => Math.abs(z - b) > 10))
    for (const x of [RIVER.x0 - 0.6, RIVER.x1 + 0.6]) box(0.3, 1, 0.3, M.white, x, 0.5, z);

// Jalan, trotoar, marka
for (const [x1, z1, x2, z2] of ROADS) {
  const vert = x1 === x2, len = Math.abs(vert ? z2 - z1 : x2 - x1) + 14;
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  box(vert ? 14 : len, 0.1, vert ? len : 14, M.road, cx, vert ? 0.01 : 0.02, cz);
  for (let t = -len / 2 + 14; t < len / 2 - 10; t += 8) {
    const x = vert ? cx : cx + t, z = vert ? cz + t : cz;
    const crossing = ROADS.some(([a, b, c, d]) => vert
      ? b === d && Math.abs(z - b) < 10 && x >= a - 7 && x <= c + 7
      : a === c && Math.abs(x - a) < 10 && z >= b - 7 && z <= d + 7);
    if (!crossing) box(vert ? 0.3 : 3.5, 0.02, vert ? 3.5 : 0.3, M.yellow, x, 0.08, z);
  }
}
const onRoad = (x, z, pad = 0) => ROADS.some(([a, b, c, d]) =>
  x > a - 7 - pad && x < c + 7 + pad && z > b - 7 - pad && z < d + 7 + pad);

// Jembatan
for (const z of BRIDGES) {
  box(42, 1, 18, M.bridge, 60, -0.5, z);
  for (const x of [50, 70]) box(3, 4, 14, M.bridge, x, -3, z);
  for (const s of [-8.6, 8.6]) {
    box(42, 1.2, 0.5, M.red, 60, 0.6, z + s);
    addCollider({ x0: RIVER.x0, x1: RIVER.x1, z0: z + s - 0.4, z1: z + s + 0.4, h: 1.2 });
    for (const x of [44, 76]) box(1.2, 14, 1.2, M.red, x, 7, z + s);
    for (let i = 0; i <= 8; i++) { // kabel gantung melengkung
      const x = 44 + i * 4, top = 6 + 8 * Math.pow((i - 4) / 4, 2);
      box(0.2, top, 0.2, M.white, x, top / 2, z + s);
      if (i < 8) {
        const next = 6 + 8 * Math.pow((i - 3) / 4, 2);
        const g = new THREE.BoxGeometry(Math.hypot(4, next - top), 0.35, 0.35);
        g.rotateZ(Math.atan2(next - top, 4));
        put(g, M.red, x + 2, (top + next) / 2, z + s);
      }
    }
  }
}

/* ----- Kota ----- */
function windowTexture(wall, glass) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = wall; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    g.fillStyle = rand() < 0.15 ? '#ffe2a0' : glass;
    g.fillRect(x * 32 + 6, y * 32 + 7, 20, 19);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const facades = [['#d8cbb4', '#48657c'], ['#9db4c4', '#2f4f6e'], ['#b96f55', '#33424f'], ['#e7e3da', '#5b7f91'], ['#6f7b8c', '#a9d0e6']]
  .map(([w, g]) => new THREE.MeshLambertMaterial({ map: windowTexture(w, g) }));

function building(x, z, w, d, h) {
  box(w, h, d, pick(facades), x, h / 2, z, 0, 12);
  box(w + 0.6, 0.6, d + 0.6, M.roof, x, h + 0.3, z);
  if (rand() < 0.6) box(rand(2, 4), rand(1, 3), rand(2, 4), M.metal, x + rand(-w / 4, w / 4), h + 1.4, z + rand(-d / 4, d / 4));
  solid(x, z, w, d, h);
}
const park = { x0: -151, x1: -89, z0: 9, z1: 111 };
function fill(xa, xb, za, zb, fn) { // isi satu blok di antara jalan
  const nx = Math.max(1, Math.round((xb - xa) / 30)), nz = Math.max(1, Math.round((zb - za) / 34));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const w = (xb - xa) / nx, d = (zb - za) / nz;
    fn(xa + w * (i + 0.5), za + d * (j + 0.5), w, d);
  }
}
const xs = [-300, -240, -160, -80, 0, 40], zs = [-300, -240, -120, 0, 120, 240, 300];
const trees = [];
const tree = (x, z, s) => { trees.push([x, z, s]); addCollider({ x, z, r: 0.6 * s, h: 9.5 * s, cr: 2.6 * s }); };
for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
  const xa = xs[i] + (i === 0 ? 4 : 11), xb = xs[i + 1] - (i === 4 ? 4 : 11);
  const za = zs[j] + (j === 0 ? 4 : 11), zb = zs[j + 1] - (j === 5 ? 4 : 11);
  box(xb - xa + 4, 0.16, zb - za + 4, M.walk, (xa + xb) / 2, 0, (za + zb) / 2);
  if (i === 2 && j === 3) { // taman kota
    plane(park.x0, park.x1, park.z0, park.z1, M.grass, 0.14);
    cyl(9, 9.5, 0.8, M.white, -120, 0.4, 60, 24); cyl(8, 8, 0.2, M.blue, -120, 0.82, 60, 24);
    cyl(0.8, 1.2, 4, M.white, -120, 2, 60);
    addCollider({ x: -120, z: 60, r: 9.5, h: 1 });
    for (let k = 0; k < 40; k++) {
      const x = rand(park.x0 + 4, park.x1 - 4), z = rand(park.z0 + 4, park.z1 - 4);
      if (Math.hypot(x + 120, z - 60) > 16) tree(x, z, rand(0.7, 1));
    }
    continue;
  }
  const tall = Math.max(0, 1 - Math.hypot((xa + xb) / 2 + 100, (za + zb) / 2 + 60) / 220);
  fill(xa, xb, za, zb, (x, z, w, d) => {
    if (rand() < 0.08) return;
    building(x, z, w - rand(5, 9), d - rand(5, 9), rand(7, 18) + tall * rand(10, 55));
  });
}
// Lampu jalan
for (const x of [-240, -160, -80, 0]) for (let z = -220; z <= 220; z += 36) {
  if (onRoad(x + 9, z, 1)) continue;
  cyl(0.15, 0.2, 7, M.dark, x + 8.4, 3.5, z, 6);
  box(2, 0.2, 0.3, M.dark, x + 7.5, 7, z); box(0.8, 0.25, 0.5, M.lamp, x + 6.6, 6.85, z);
  addCollider({ x: x + 8.4, z, r: 0.25, h: 7 });
}

/* ----- Kawasan industri ----- */
const chimneys = [];
function factory(x, z) {
  box(34, 10, 24, pick([M.metal, M.rust, M.white, M.blue]), x, 5, z);
  for (let i = -2; i <= 2; i++) {
    const g = new THREE.CylinderGeometry(3.4, 3.4, 24, 3);
    g.rotateX(Math.PI / 2); g.rotateZ(Math.PI);
    put(g, M.roof, x + i * 6.6, 11.6, z);
  }
  box(8, 6, 0.4, M.dark, x - 6, 3, z + 12.1);
  solid(x, z, 34, 24, 13);
  cyl(1.6, 2.2, 30, M.white, x + 20, 15, z - 8);
  cyl(1.75, 1.75, 3, M.red, x + 20, 28, z - 8); cyl(1.9, 1.9, 3, M.red, x + 20, 20, z - 8);
  addCollider({ x: x + 20, z: z - 8, r: 2.2, h: 30 });
  chimneys.push([x + 20, 31, z - 8]);
}
function tanks(x, z) {
  for (const [dx, dz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
    cyl(7, 7, 11, M.white, x + dx, 5.5, z + dz, 20);
    cyl(1, 7, 2, M.metal, x + dx, 12, z + dz, 20);
    addCollider({ x: x + dx, z: z + dz, r: 7, h: 12 });
  }
}
function containers(x, z) {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const n = 1 + Math.floor(rand(0, 3));
    for (let k = 0; k < n; k++) box(12, 3, 3.4, pick([M.red, M.blue, M.green, M.yellow, M.rust]), x + i * 15, 1.5 + k * 3.05, z + j * 9);
    solid(x + i * 15, z + j * 9, 12, 3.4, n * 3);
  }
}
factory(108, -200); factory(108, -60); containers(108, -270); tanks(108, -20 - 140);
factory(188, -180); tanks(190, -60); containers(190, -270); factory(270, -200);
containers(270, -60); tanks(270, -150); factory(190, -20 - 10);

/* ----- Hutan ----- */
for (let i = 0; i < 1500 && trees.length < 900; i++) {
  const x = rand(84, 297), z = rand(6, 297);
  if (!onRoad(x, z, 3) && !(Math.hypot(x - 190, z - 60) < 24)) tree(x, z, rand(0.8, 1.7));
}
// Pondok di tengah hutan
box(10, 5, 8, M.wood, 190, 2.5, 60);
{ const g = new THREE.ConeGeometry(8, 4, 4); g.rotateY(Math.PI / 4); put(g, M.red, 190, 7, 60); }
solid(190, 60, 10, 8, 7);

const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.5, 3, 6), M.wood, trees.length);
const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 7, 7), mat(0xffffff), trees.length);
const dummy = new THREE.Object3D(), col = new THREE.Color();
trees.forEach(([x, z, s], i) => {
  dummy.scale.setScalar(s); dummy.rotation.y = rand(0, 6);
  dummy.position.set(x, 1.5 * s, z); dummy.updateMatrix(); trunk.setMatrixAt(i, dummy.matrix);
  dummy.position.y = 6 * s; dummy.updateMatrix(); crown.setMatrixAt(i, dummy.matrix);
  crown.setColorAt(i, col.setHSL(rand(0.27, 0.36), 0.45, rand(0.22, 0.34)));
});
for (const m of [trunk, crown]) { m.castShadow = true; m.frustumCulled = false; scene.add(m); }
flush();

// Asap cerobong
const smokeGeo = new THREE.SphereGeometry(2, 7, 6);
const smoke = [];
for (const [x, y, z] of chimneys) for (let i = 0; i < 4; i++) {
  const m = new THREE.Mesh(smokeGeo, new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, depthWrite: false }));
  scene.add(m); smoke.push({ m, x, y, z, t: i / 4 });
}

/* ========== 5. MOBIL DAN PEMAIN ========== */
const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.35, 12); wheelGeo.rotateZ(Math.PI / 2);
function part(parent, w, h, d, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
function makeCar(color, x, z, heading) {
  const g = new THREE.Group(), paint = mat(color);
  part(g, 2.2, 0.7, 4.4, paint, 0, 0.8, 0);
  part(g, 2, 0.65, 2.1, mat(0x243447), 0, 1.45, -0.3);
  part(g, 2.05, 0.12, 2, paint, 0, 1.82, -0.35);
  for (const s of [-0.7, 0.7]) { part(g, 0.45, 0.22, 0.1, M.lamp, s, 0.9, 2.22); part(g, 0.45, 0.22, 0.1, M.red, s, 0.9, -2.22); }
  for (const wx of [-1.1, 1.1]) for (const wz of [-1.45, 1.45]) {
    const w = new THREE.Mesh(wheelGeo, M.dark); w.position.set(wx, 0.45, wz); g.add(w);
  }
  g.position.set(x, 0, z); g.rotation.y = heading; scene.add(g);
  return { g, pos: g.position, heading, speed: 0 };
}
const parked = [
  makeCar(0xd9362b, -74, 22, 0), makeCar(0xf2b705, -154, -40, 0), makeCar(0x1f6fd1, 6, 60, Math.PI),
  makeCar(0x20a060, 134, -150, 0), makeCar(0xeeeeee, 146, 40, Math.PI), makeCar(0x7a3fb0, -100, 126, Math.PI / 2)
];
// Lalu lintas: berputar searah jarum jam di lajur kiri
const traffic = [];
for (const [x0, x1, z0, z1, n] of [[-240, -80, -120, 0, 3], [-160, 0, 0, 120, 3], [0, 240, -120, 120, 5], [-240, -80, 120, 240, 3], [140, 240, -240, -120, 2]]) {
  const o = 3.5;
  const pts = [[x0 - o, z0 - o], [x1 + o, z0 - o], [x1 + o, z1 + o], [x0 - o, z1 + o]];
  const lens = pts.map((p, i) => Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]));
  const total = lens.reduce((a, b) => a + b);
  for (let k = 0; k < n; k++) {
    const c = makeCar(pick([0xffffff, 0x444a55, 0xb8382e, 0x2d7dd2, 0xe09f3e, 0x3a9d6e]), 0, 0, 0);
    Object.assign(c, { pts, lens, total, s: total * k / n, cruise: rand(9, 13) });
    traffic.push(c);
  }
}
function trafficPose(c) {
  let s = c.s % c.total, i = 0;
  while (s > c.lens[i]) s -= c.lens[i++];
  const a = c.pts[i], b = c.pts[(i + 1) % 4], t = s / c.lens[i];
  c.pos.set(a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t);
  c.g.rotation.y = c.heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
}
traffic.forEach(trafficPose);
const cars = parked.concat(traffic);

function makePerson(shirt) {
  const g = new THREE.Group(), skin = mat(0xc98e64), pants = mat(0x2d3a55), top = mat(shirt);
  part(g, 0.8, 0.9, 0.45, top, 0, 1.45, 0);
  part(g, 0.55, 0.55, 0.55, skin, 0, 2.2, 0);
  part(g, 0.6, 0.2, 0.6, M.dark, 0, 2.52, 0);
  const limb = (x, y, h, material) => {
    const p = new THREE.Group(); p.position.set(x, y, 0);
    part(p, 0.28, h, 0.3, material, 0, -h / 2, 0); g.add(p); return p;
  };
  g.userData.limbs = [limb(-0.22, 1, 1, pants), limb(0.22, 1, 1, pants), limb(-0.56, 1.85, 0.85, skin), limb(0.56, 1.85, 0.85, skin)];
  scene.add(g); return g;
}
function swing(person, phase, amount) {
  const a = Math.sin(phase) * amount, l = person.userData.limbs;
  l[0].rotation.x = a; l[1].rotation.x = -a; l[2].rotation.x = -a; l[3].rotation.x = a;
}
const SPAWN = { x: -68, z: 22 };
const player = { g: makePerson(0xffb000), car: null, vy: 0, phase: 0 };
player.g.position.set(SPAWN.x, 0, SPAWN.z);
// Pejalan kaki di trotoar
const walkers = [];
for (let i = 0; i < 28; i++) {
  const x = pick([-240, -160, -80, 0]) + pick([-9.5, 9.5]);
  const w = { g: makePerson(pick([0xd9536f, 0x4ea8de, 0x80b918, 0xffffff, 0x9d4edd])), z: rand(-230, 230), dir: pick([-1, 1]), v: rand(1.4, 2.4), phase: rand(0, 6) };
  w.g.position.x = x; walkers.push(w);
}

/* ========== 6. INPUT ========== */
const keys = {}, stick = { x: 0, y: 0 };
let playing = false, camYaw = Math.PI, camPitch = 0.32, camDist = 11, lastDrag = -10, clock = 0;
function press(code) {
  if (code === 'KeyE') toggleCar();
  if (code === 'KeyM') $('minimap').classList.toggle('big');
  if (code === 'KeyR') respawn();
}
addEventListener('keydown', e => {
  if (!playing) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (!e.repeat) press(e.code);
  keys[e.code] = true;
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

const canvas = $('game');
let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag || drag.id !== e.pointerId) return;
  camYaw -= (e.clientX - drag.x) * 0.006;
  camPitch = Math.max(0.05, Math.min(1.2, camPitch + (e.clientY - drag.y) * 0.004));
  drag.x = e.clientX; drag.y = e.clientY; lastDrag = clock;
});
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => { drag = null; });
canvas.addEventListener('wheel', e => { camDist = Math.max(6, Math.min(30, camDist + Math.sign(e.deltaY) * 1.5)); }, { passive: true });

const pad = $('stick'), knob = pad.firstElementChild;
function moveStick(e) {
  const r = pad.getBoundingClientRect();
  let x = (e.clientX - r.left - r.width / 2) / 45, y = (e.clientY - r.top - r.height / 2) / 45;
  const l = Math.max(1, Math.hypot(x, y));
  stick.x = x / l; stick.y = y / l;
  knob.style.transform = `translate(${stick.x * 35}px,${stick.y * 35}px)`;
}
pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); moveStick(e); });
pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) moveStick(e); });
for (const ev of ['pointerup', 'pointercancel']) pad.addEventListener(ev, () => { stick.x = stick.y = 0; knob.style.transform = ''; });
for (const b of document.querySelectorAll('#buttons button')) {
  b.addEventListener('pointerdown', e => { e.preventDefault(); keys[b.dataset.key] = true; press(b.dataset.key); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { keys[b.dataset.key] = false; });
}
$('play').addEventListener('click', e => {
  e.currentTarget.blur();
  $('start').hidden = true; $('hud').hidden = false; playing = true;
});

/* ========== 7. LOGIKA ========== */
const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const nearestCar = () => cars.filter(c => dist2D(c.pos, player.g.position) < 4.5)
  .sort((a, b) => dist2D(a.pos, player.g.position) - dist2D(b.pos, player.g.position))[0];

function toggleCar() {
  const p = player.g.position;
  if (player.car) {
    const c = player.car;
    if (Math.abs(c.speed) > 6) return; // terlalu kencang untuk turun
    c.speed = 0;
    // turun di sisi kanan; jika terhalang, coba sisi lain
    for (const side of [1, -1]) {
      p.set(c.pos.x - Math.cos(c.heading) * 2.4 * side, 0, c.pos.z + Math.sin(c.heading) * 2.4 * side);
      if (!pushOut(p, 0.5)) break;
    }
    player.car = null; player.g.visible = true;
  } else {
    const c = nearestCar();
    if (!c) return;
    const i = traffic.indexOf(c);
    if (i >= 0) { traffic.splice(i, 1); parked.push(c); }
    c.speed = 0; player.car = c; player.g.visible = false; player.vy = 0;
  }
}
function respawn() {
  if (player.car) { player.car.speed = 0; player.car = null; player.g.visible = true; }
  player.g.position.set(SPAWN.x, 0, SPAWN.z); camYaw = Math.PI; player.vy = 0;
}
const axis = (neg, pos) => (pos.some(k => keys[k]) ? 1 : 0) - (neg.some(k => keys[k]) ? 1 : 0);

function updateCar(c, dt) {
  const gas = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) - stick.y;
  const steer = axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) - stick.x;
  const max = keys.ShiftLeft || keys.ShiftRight ? 38 : 28;
  c.speed += gas * (gas * c.speed < 0 ? 38 : 16) * dt;
  c.speed *= Math.exp(-(keys.Space ? 2.6 : gas ? 0.15 : 0.9) * dt);
  c.speed = Math.max(-10, Math.min(max, c.speed));
  const turn = Math.max(-1, Math.min(1, c.speed / 9));
  c.heading += steer * turn * (keys.Space ? 2.6 : 1.8) * dt;
  c.pos.x += Math.sin(c.heading) * c.speed * dt;
  c.pos.z += Math.cos(c.heading) * c.speed * dt;
  let hit = false;
  for (const off of [1.6, 0, -1.6]) { // tiga lingkaran sepanjang badan mobil
    const fx = Math.sin(c.heading) * off, fz = Math.cos(c.heading) * off;
    const p = { x: c.pos.x + fx, z: c.pos.z + fz };
    let h = pushOut(p, 1.2);
    for (const o of cars) if (o !== c) {
      const dx = p.x - o.pos.x, dz = p.z - o.pos.z, d = Math.hypot(dx, dz);
      if (d < 2.8 && d > 0.01) { p.x += dx / d * (2.8 - d); p.z += dz / d * (2.8 - d); h = true; }
    }
    if (h) { c.pos.x = p.x - fx; c.pos.z = p.z - fz; hit = true; }
  }
  if (hit) c.speed *= Math.exp(-5 * dt);
  c.g.rotation.y = c.heading;
  player.g.position.set(c.pos.x, 0, c.pos.z);
}

function updateFoot(dt) {
  let f = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) - stick.y;
  let r = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']) + stick.x;
  const len = Math.hypot(f, r), p = player.g.position;
  const run = keys.ShiftLeft || keys.ShiftRight, speed = run ? 13 : 6;
  if (len > 0.1) {
    const s = Math.min(1, len) / len; f *= s; r *= s;
    const dx = Math.sin(camYaw) * f - Math.cos(camYaw) * r;
    const dz = Math.cos(camYaw) * f + Math.sin(camYaw) * r;
    p.x += dx * speed * dt; p.z += dz * speed * dt;
    player.g.rotation.y = Math.atan2(dx, dz);
    player.phase += speed * dt * 1.5;
  }
  swing(player.g, player.phase, len > 0.1 ? (run ? 1 : 0.6) : 0);
  if (keys.Space && p.y === 0) player.vy = 8;
  player.vy -= 22 * dt;
  p.y = Math.max(0, p.y + player.vy * dt);
  if (p.y === 0) player.vy = 0;
  pushOut(p, 0.5);
  for (const c of cars) {
    const d = dist2D(p, c.pos);
    if (d < 2 && d > 0.01) { p.x += (p.x - c.pos.x) / d * (2 - d); p.z += (p.z - c.pos.z) / d * (2 - d); }
  }
}

function updateTraffic(dt) {
  const obstacles = cars.concat(player.car ? [] : [{ pos: player.g.position }]);
  for (const c of traffic) {
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    // jika dua mobil saling menunggu terlalu lama, salah satu jalan terus
    const ignoreTraffic = c.wait > 4;
    const blocked = obstacles.some(o => {
      if (o === c || (ignoreTraffic && traffic.includes(o))) return false;
      const dx = o.pos.x - c.pos.x, dz = o.pos.z - c.pos.z, ahead = dx * fx + dz * fz;
      return ahead > 0 && ahead < 8 && Math.abs(dx * fz - dz * fx) < 2.2;
    });
    c.speed += ((blocked ? 0 : c.cruise) - c.speed) * Math.min(1, dt * (blocked ? 8 : 1.2));
    c.s += c.speed * dt;
    c.wait = c.speed < 1 ? (c.wait || 0) + dt : (c.wait > 4 && c.wait < 6 ? c.wait + dt : 0);
    trafficPose(c);
  }
}

function updateCamera(dt) {
  const c = player.car, p = player.g.position;
  if (c && clock - lastDrag > 1.5 && Math.abs(c.speed) > 1) {
    const diff = Math.atan2(Math.sin(c.heading - camYaw), Math.cos(c.heading - camYaw));
    camYaw += diff * Math.min(1, dt * 3);
  }
  const d = camDist + (c ? 3 : 0), ty = p.y + 2.4;
  const bx = -Math.sin(camYaw) * Math.cos(camPitch), bz = -Math.cos(camYaw) * Math.cos(camPitch), by = Math.sin(camPitch);
  let reach = d; // dekatkan kamera jika terhalang gedung
  for (let t = 1; t <= d; t += 0.5) {
    const x = p.x + bx * t, z = p.z + bz * t, y = ty + by * t;
    if (nearby(x, z).some(o => y < o.h && (o.r === undefined
      ? x > o.x0 - 0.6 && x < o.x1 + 0.6 && z > o.z0 - 0.6 && z < o.z1 + 0.6
      : o.r > 0.5 && Math.hypot(x - o.x, z - o.z) < (o.cr || o.r) + 0.6))) {
      reach = Math.max(1.5, t - 0.8); break;
    }
  }
  camera.position.set(p.x + bx * reach, ty + by * reach, p.z + bz * reach);
  camera.lookAt(p.x, ty, p.z);
  sun.position.set(p.x + 60, 110, p.z + 40);
  sun.target.position.set(p.x, 0, p.z);
}

/* ========== 8. PETA KECIL DAN HUD ========== */
const mapBase = document.createElement('canvas'); mapBase.width = mapBase.height = 600;
{
  const g = mapBase.getContext('2d');
  const rect = (x0, z0, x1, z1, c) => { g.fillStyle = c; g.fillRect(x0 + 300, z0 + 300, x1 - x0, z1 - z0); };
  rect(-300, -300, 40, 300, '#8f8d86'); rect(80, -300, 300, 0, '#a58f6d'); rect(80, 0, 300, 300, '#3f6b35');
  rect(park.x0, park.z0, park.x1, park.z1, '#5d9444'); rect(40, -300, 80, 300, '#2b86b8');
  for (const list of grid.values()) for (const c of list) if (c.r === undefined && c.h > 2) rect(c.x0, c.z0, c.x1, c.z1, '#585c66');
  for (const [a, b, c, d] of ROADS) rect(a - 7, b - 7, c + 7, d + 7, '#e8e6df');
}
const mini = $('minimap'), mg = mini.getContext('2d');
function drawMap() {
  const p = player.g.position, big = mini.classList.contains('big');
  const span = big ? 600 : 180, k = 360 / span;
  const ox = big ? -300 : p.x - span / 2, oz = big ? -300 : p.z - span / 2;
  mg.fillStyle = '#16202e'; mg.fillRect(0, 0, 360, 360);
  mg.drawImage(mapBase, -(ox + 300) * k, -(oz + 300) * k, 600 * k, 600 * k);
  mg.fillStyle = '#ff5a4d';
  for (const c of cars) mg.fillRect((c.pos.x - ox) * k - 3, (c.pos.z - oz) * k - 3, 6, 6);
  const h = player.car ? player.car.heading : player.g.rotation.y;
  mg.save(); mg.translate((p.x - ox) * k, (p.z - oz) * k); mg.rotate(Math.PI - h);
  mg.fillStyle = '#ffb000'; mg.strokeStyle = '#16202e'; mg.lineWidth = 3;
  mg.beginPath(); mg.moveTo(0, -13); mg.lineTo(9, 10); mg.lineTo(0, 5); mg.lineTo(-9, 10); mg.closePath();
  mg.stroke(); mg.fill(); mg.restore();
}
function placeName(p) {
  if (p.x > RIVER.x0 - 2 && p.x < RIVER.x1 + 2) return BRIDGES.some(z => Math.abs(p.z - z) < 10) ? 'Jembatan Merah' : 'Tepi Sungai';
  if (p.x > RIVER.x1) return p.z < 0 ? 'Kawasan Industri' : 'Hutan Timur';
  if (p.x > park.x0 && p.x < park.x1 && p.z > park.z0 && p.z < park.z1) return 'Taman Kota';
  return 'Pusat Kota';
}
function updateHud() {
  $('placeName').textContent = placeName(player.g.position);
  $('speed').hidden = !player.car;
  if (player.car) $('kmh').textContent = Math.round(Math.abs(player.car.speed) * 3.6);
  $('hint').textContent = player.car ? 'E: turun dari mobil' : nearestCar() ? 'E: naik mobil' : '';
  drawMap();
}

/* ========== 9. LOOP ========== */
const waterPos = water.geometry.attributes.position;
function step(dt) {
  clock += dt;
  if (player.car) updateCar(player.car, dt); else if (playing) updateFoot(dt);
  updateTraffic(dt);
  for (const w of walkers) {
    const near = Math.hypot(w.g.position.x - player.g.position.x, w.z - player.g.position.z) < 2;
    if (!near) { w.z += w.dir * w.v * dt; w.phase += w.v * dt * 3; }
    if (Math.abs(w.z) > 235) w.dir = -Math.sign(w.z);
    w.g.position.z = w.z; w.g.rotation.y = w.dir > 0 ? 0 : Math.PI;
    swing(w.g, w.phase, near ? 0 : 0.5);
  }
  for (const s of smoke) {
    s.t = (s.t + dt * 0.16) % 1;
    s.m.position.set(s.x + s.t * 14, s.y + s.t * 18, s.z);
    s.m.scale.setScalar(0.6 + s.t * 2);
    s.m.material.opacity = 0.65 * (1 - s.t);
  }
  for (let i = 0; i < waterPos.count; i++) waterPos.setZ(i, Math.sin(waterPos.getY(i) * 0.35 + clock * 2 + waterPos.getX(i) * 0.3) * 0.25);
  waterPos.needsUpdate = true;
  updateCamera(dt);
}
let prev = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, Math.max(0, (now - prev) / 1000)); prev = now;
  step(dt);
  if (playing) updateHud();
  renderer.render(scene, camera);
});

window.kotaSungai = { player, cars, step, renderer, scene, camera, keys, updateHud, setCamera: (y, p, d) => { camYaw = y; camPitch = p; camDist = d; lastDrag = 1e9; } };
})();
