// CRIME WORLD STORIES v10.5 - game1.js (konfigurasi, peta, mobil, menu)
'use strict';
// Tempel konfigurasi dari Firebase Console di sini (Project settings > Your apps > Web).
// Selama nilainya null, mode online hanya berjalan antar-tab di browser yang sama (mode uji).
//
// window.FIREBASE_CONFIG = {
//   apiKey: "...",
//   authDomain: "nama-proyek.firebaseapp.com",
//   databaseURL: "https://nama-proyek-default-rtdb.asia-southeast1.firebasedatabase.app",
//   projectId: "nama-proyek",
//   appId: "..."
// };
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyAjww3w6Kqdgg_MVWkKBPr6vgr33ALOM_0",
  authDomain: "crime-world-stories-game.firebaseapp.com",
  databaseURL: "https://crime-world-stories-game-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "crime-world-stories-game",
  storageBucket: "crime-world-stories-game.firebasestorage.app",
  messagingSenderId: "398257508040",
  appId: "1:398257508040:web:d2a04a4c5fc02321551ffd"
};

const $ = id => document.getElementById(id);
if (!window.THREE) { window.gameError = 'Mesin 3D (Three.js) gagal diunduh. Periksa internet, matikan pemblokir iklan, lalu muat ulang.'; throw new Error(window.gameError); }

/* ========== 1. DASAR ========== */
let renderer;
for (const antialias of [true, false]) { // coba lagi dengan mode ringan jika gagal
  try { renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias }); break; } catch (e) {}
}
if (!renderer) { window.gameError = 'Grafis 3D (WebGL) tidak aktif di browser ini. Coba Chrome terbaru, aktifkan akselerasi perangkat keras, atau tutup tab lain lalu muat ulang.'; throw new Error(window.gameError); }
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
const hemi = new THREE.HemisphereLight(0xdcecff, 0x55603f, 0.62);
scene.add(hemi);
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
    if (c.off) continue; // palang sedang terbuka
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
  pos.x = Math.max(-598, Math.min(598, pos.x));
  pos.z = Math.max(-298, Math.min(998, pos.z));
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
function flush(target = scene) {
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
    target.add(mesh);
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
// jalan menuju bandara
ROADS.push([-330, -120, -240, -120], [-330, 120, -240, 120], [-330, -120, -330, 120]);
ROADS.push([-240, -120, 240, -120], [-240, 120, 240, 120], [140, 0, 240, 0], [140, -240, 240, -240], [140, 240, 240, 240]);
ROADS.push(
  [240, -240, 470, -240], [240, -120, 470, -120], [470, -240, 470, -120], // Pelabuhan Niaga
  [240, 0, 440, 0], [240, 120, 440, 120], [240, 240, 440, 240], [440, 0, 440, 560], // wilayah timur
  [-240, 240, -240, 560], [-80, 240, -80, 940], [140, 240, 140, 560], [-440, 420, -440, 560], // selatan
  [-440, 420, 440, 420], [-440, 560, 0, 560], [140, 560, 440, 560],
  [-400, 740, -400, 940], [-280, 740, -280, 940], [-180, 740, -180, 940], [0, 740, 0, 940], // Kota Aregon
  [-400, 740, 0, 740], [-400, 840, 0, 840], [-400, 940, 0, 940]
);

const plane = (x0, x1, z0, z1, material, y) => box(x1 - x0, 0.1, z1 - z0, material, (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2);
plane(-300, RIVER.x0, -300, 300, M.cityFloor, 0);
plane(-600, -300, -300, 300, M.grass, 0);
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
  // peta cahaya malam: sebagian jendela menyala (acakan sendiri agar susunan kota tidak berubah)
  const e = document.createElement('canvas'); e.width = e.height = 128;
  const eg = e.getContext('2d'); eg.fillStyle = '#000'; eg.fillRect(0, 0, 128, 128);
  let biji = [...wall + glass].reduce((a, h) => (a * 31 + h.charCodeAt(0)) % 2147483647, 7);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    biji = (biji * 16807) % 2147483647;
    if (biji / 2147483647 > 0.55) continue;
    eg.fillStyle = ['#ffd97a', '#ffeec0', '#bfe3ff'][biji % 5 % 3];
    eg.fillRect(x * 32 + 6, y * 32 + 7, 20, 19);
  }
  const nyala = new THREE.CanvasTexture(e);
  nyala.wrapS = nyala.wrapT = THREE.RepeatWrapping;
  t.userData = { nyala };
  return t;
}
const facades = [['#d8cbb4', '#48657c'], ['#9db4c4', '#2f4f6e'], ['#b96f55', '#33424f'], ['#e7e3da', '#5b7f91'], ['#6f7b8c', '#a9d0e6']]
  .map(([w, g]) => {
    const map = windowTexture(w, g);
    return new THREE.MeshLambertMaterial({ map, emissive: 0x000000, emissiveMap: map.userData.nyala });
  });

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
  if (j === 4 && (i === 1 || i === 2)) continue; // lahan Zona Kasino
  const tall = Math.max(0, 1 - Math.hypot((xa + xb) / 2 + 100, (za + zb) / 2 + 60) / 220);
  fill(xa, xb, za, zb, (x, z, w, d) => {
    if (rand() < 0.08) return;
    building(x, z, w - rand(5, 9), d - rand(5, 9), rand(7, 18) + tall * rand(10, 55));
  });
}
// Lampu jalan
const titikLampu = [];
for (const x of [-240, -160, -80, 0]) for (let z = -220; z <= 220; z += 36) {
  if (onRoad(x + 9, z, 1)) continue;
  cyl(0.15, 0.2, 7, M.dark, x + 8.4, 3.5, z, 6);
  box(2, 0.2, 0.3, M.dark, x + 7.5, 7, z); box(0.8, 0.25, 0.5, M.lamp, x + 6.6, 6.85, z);
  addCollider({ x: x + 8.4, z, r: 0.25, h: 7 });
  titikLampu.push([x + 6.6, z]);
}
function teksturCahaya() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,.4)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const CAHAYA = teksturCahaya();
const bahanCahaya = (color, opacity) => new THREE.MeshBasicMaterial({ color, opacity, map: CAHAYA, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const cahayaLampu = new THREE.Group(); cahayaLampu.visible = false; scene.add(cahayaLampu);
{
  const tanah = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), bahanCahaya(0xffd27a, 0.55), titikLampu.length);
  const m = new THREE.Matrix4();
  titikLampu.forEach(([x, z], i) => tanah.setMatrixAt(i, m.makeTranslation(x, 0.32, z)));
  tanah.frustumCulled = false;
  const halo = new THREE.BufferGeometry();
  halo.setAttribute('position', new THREE.Float32BufferAttribute(titikLampu.flatMap(([x, z]) => [x, 6.7, z]), 3));
  cahayaLampu.add(tanah, new THREE.Points(halo, new THREE.PointsMaterial({ color: 0xffe7a0, size: 3.4, map: CAHAYA, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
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


/* ----- Papan nama ----- */
function sign(text, w, h, x, y, z, ry, bg = '#1a1030', fg = '#ffd34d') {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(5, 5, c.width - 10, c.height - 10);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${Math.round(c.height * 0.55)}px sans-serif`;
  g.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 30);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t }));
  m.position.set(x, y, z); m.rotation.y = ry; scene.add(m);
}

/* ----- Zona Kasino ----- */
const CASINO = { x0: -233, x1: -87, z0: 127, z1: 233 };
const glow = c => { const m = new THREE.MeshBasicMaterial({ color: c }); m.userData.flat = true; return m; };
const neon = [glow(0xff2e88), glow(0x22e0ff), glow(0xffd34d)];
const gold = mat(0xd9a520, { emissive: 0x3a2800 }), velvet = mat(0x6b1f4a), night = mat(0x2a2350);
for (const [x0, x1] of [[-233, -167], [-153, -87]]) plane(x0, x1, CASINO.z0, CASINO.z1, M.walk, 0.14);
const bands = (x, z, w, d, ys) => ys.forEach((y, i) => box(w + 0.5, 0.35, d + 0.5, neon[i % 3], x, y, z));
// Kasino Emas
box(34, 16, 60, velvet, -208, 8, 180); bands(-208, 180, 34, 60, [4.5, 11, 16.2]);
box(36, 1.2, 62, gold, -208, 17, 180);
put(new THREE.SphereGeometry(12, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), gold, -208, 17.5, 180);
for (let z = 156; z <= 204; z += 8) if (Math.abs(z - 180) > 5) cyl(0.7, 0.7, 9, gold, -189, 4.5, z);
box(8, 0.8, 30, gold, -188, 9.4, 180); box(0.4, 6, 9, M.dark, -190.9, 3, 180);
plane(-191, -167, 175, 185, M.red, 0.18);
sign('KASINO EMAS', 30, 5, -190.7, 13.2, 180, Math.PI / 2);
solid(-208, 180, 34, 60, 29);
// Menara hotel
for (const [z, h, w, name, m, col] of [[157, 52, 26, 'HOTEL BINTANG', night, '#22e0ff'], [206, 30, 30, 'LUCKY 7', velvet, '#ff5aa5']]) {
  box(w, h, w, m, -112, h / 2, z);
  for (let y = 9; y < h - 6; y += 5) box(w + 0.2, 1.6, w + 0.2, neon[2], -112, y, z);
  bands(-112, z, w, w, [6, h]);
  box(0.4, 4, 7, M.dark, -112 - w / 2 - 0.1, 2, z);
  sign(name, w - 2, 4, -112 - w / 2 - 0.5, h - 3, z, -Math.PI / 2, '#120b24', col);
  solid(-112, z, w, w, h);
}
// Air mancur, dadu raksasa, roda roulette
cyl(5, 5.4, 0.9, gold, -176, 0.45, 150, 24); cyl(4.4, 4.4, 0.2, M.blue, -176, 0.95, 150, 24);
cyl(0.4, 0.7, 4, M.white, -176, 2.4, 150); addCollider({ x: -176, z: 150, r: 5.4, h: 1 });
for (const [x, z, s, ry] of [[-176, 208, 4, 0.5], [-175, 214, 2.6, -0.3]]) {
  box(s, s, s, M.white, x, s / 2 + 0.1, z, ry);
  for (const [a, b] of [[-0.25, -0.25], [0, 0], [0.25, 0.25]]) {
    const dx = a * s * Math.cos(ry) + b * s * Math.sin(ry), dz = -a * s * Math.sin(ry) + b * s * Math.cos(ry);
    cyl(s * 0.09, s * 0.09, 0.1, M.dark, x + dx, s + 0.14, z + dz, 10);
  }
  solid(x, z, s, s, s);
}
cyl(6, 6, 1, M.wood, -141, 0.6, 180, 32);
for (let i = 0; i < 16; i++) {
  const a = i * Math.PI / 8;
  box(1.5, 0.15, 1.9, i % 2 ? M.red : M.dark, -141 + Math.sin(a) * 4.4, 1.17, 180 + Math.cos(a) * 4.4, a);
}
cyl(1.2, 2, 2.4, gold, -141, 1.6, 180); addCollider({ x: -141, z: 180, r: 6, h: 3 });
// Gerbang di atas jalan
for (const x of [-169, -151]) { box(1.6, 11, 1.6, gold, x, 5.5, 134); solid(x, 134, 1.6, 1.6, 11); }
box(19.6, 3.6, 0.8, night, -160, 10.4, 134); box(20, 0.35, 1, neon[0], -160, 12.4, 134);
sign('ZONA KASINO', 18, 3, -160, 10.4, 134.45, 0); sign('ZONA KASINO', 18, 3, -160, 10.4, 133.55, Math.PI);
// Pohon palem
const leaf = mat(0x2f8f4e);
for (let z = 144; z <= 224; z += 20) for (const x of [-169.5, -150.5]) {
  cyl(0.25, 0.4, 7, M.wood, x, 3.5, z, 6);
  for (let k = 0; k < 6; k++) {
    const g = new THREE.BoxGeometry(3.4, 0.12, 0.8); g.translate(1.6, 0, 0); g.rotateZ(-0.3);
    put(g, leaf, x, 7.2, z, k * Math.PI / 3);
  }
  addCollider({ x, z, r: 0.4, h: 7 });
}

/* ----- Bandara ----- */
const asphalt = flat(0x3b3f46), apron = flat(0x9ca0a6);
plane(-470, -390, -170, 170, apron, 0.02);
plane(-560, -520, -290, 290, asphalt, 0.04);
for (const z of [-150, 150]) plane(-520, -470, z - 9, z + 9, asphalt, 0.03);
plane(-390, -337, -70, 70, M.cityFloor, 0.02);
// Marka landasan
for (let z = -230; z <= 230; z += 24) box(0.9, 0.04, 12, M.line, -540, 0.07, z);
for (const z of [-272, 272]) for (let x = -555; x <= -525; x += 5) if (Math.abs(x + 540) > 1) box(2, 0.04, 16, M.line, x, 0.07, z);
for (const x of [-558, -522]) box(0.6, 0.04, 576, M.line, x, 0.07, 0);
for (let z = -285; z <= 285; z += 30) for (const x of [-562, -518]) box(0.5, 0.5, 0.5, M.lamp, x, 0.3, z);
for (const z of [-150, 150]) box(50, 0.04, 0.5, M.yellow, -495, 0.08, z);
for (const [text, z, turn] of [['36', 250, 0], ['18', -250, Math.PI]]) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = '#f1f1ea'; g.font = '900 88px sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 68);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.set(-Math.PI / 2, 0, turn); m.position.set(-540, 0.12, z); scene.add(m);
}
// Terminal dan menara pengawas
box(26, 13, 96, pick(facades), -374, 6.5, 0, 0, 12); box(30, 1, 102, M.white, -374, 13.5, 0);
box(0.4, 5, 80, mat(0x5fa8d3), -387.2, 2.8, 0); box(0.4, 5, 14, M.dark, -360.8, 2.5, 0);
solid(-374, 0, 26, 96, 14);
sign('BANDARA KOTA AMERDOM', 46, 5, -360.5, 10, 0, Math.PI / 2, '#0d3b66', '#ffffff');
cyl(3, 4, 30, M.white, -374, 15, 88); cyl(7, 5, 6, mat(0x35617f), -374, 33, 88, 10); cyl(7.4, 7.4, 1, M.red, -374, 36.5, 88, 10);
cyl(0.15, 0.15, 7, M.dark, -374, 40, 88, 6); addCollider({ x: -374, z: 88, r: 4, h: 37 });
// Hanggar
for (const z of [-225, 225]) {
  const g = new THREE.CylinderGeometry(24, 24, 46, 20, 1, false, 0, Math.PI);
  g.rotateZ(Math.PI / 2); g.scale(1, 0.65, 1);
  put(g, M.metal, -415, 0, z);
  box(0.6, 10, 30, M.dark, -438.2, 5, z);
  solid(-415, z, 46, 48, 15.6);
  sign(z < 0 ? 'HANGGAR A' : 'HANGGAR B', 22, 3.5, -438.8, 12.5, z, -Math.PI / 2, '#24354d', '#ffffff');
}
// Pagar pembatas, terbuka di dua jalan masuk
for (const [z0, z1] of [[-300, -132], [-108, 108], [132, 300]]) {
  for (let z = z0; z <= z1; z += 6) box(0.25, 2, 0.25, M.dark, -305, 1, z);
  for (const y of [1, 1.9]) box(0.15, 0.12, z1 - z0, M.metal, -305, y, (z0 + z1) / 2);
  addCollider({ x0: -305.4, x1: -304.6, z0, z1, h: 2 });
}
// Pesawat (hidung mengarah ke +z pada model)
function makePlane(color) {
  const g = new THREE.Group(), body = mat(0xf2f4f7), paint = mat(color);
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const tube = (r1, r2, len) => { const t = new THREE.CylinderGeometry(r1, r2, len, 14); t.rotateX(Math.PI / 2); return t; };
  add(tube(2.2, 2.2, 24), body, 0, 4, 0); add(tube(0.4, 2.2, 5), body, 0, 4, 14.5); add(tube(2.2, 0.6, 8), body, 0, 4, -16);
  add(new THREE.BoxGeometry(34, 0.4, 5), body, 0, 3.4, 0);
  add(new THREE.BoxGeometry(13, 0.3, 3), body, 0, 4.6, -17);
  add(new THREE.BoxGeometry(0.4, 7, 4), paint, 0, 8, -17);
  add(new THREE.BoxGeometry(4.5, 0.5, 20), paint, 0, 4, 0).scale.set(1, 1, 1);
  for (const x of [-8, 8]) add(tube(1.2, 1.2, 5), paint, x, 2.2, 1);
  for (const [x, z] of [[-3, -1], [3, -1], [0, 11]]) add(new THREE.BoxGeometry(0.5, 2.4, 0.9), M.dark, x, 1.1, z);
  scene.add(g); return g;
}
[[-120, 0xd9362b], [0, 0x1f6fd1], [120, 0x20a060]].forEach(([z, color]) => {
  const p = makePlane(color); p.position.set(-428, 0, z); p.rotation.y = Math.PI / 2;
  solid(-428, z, 34, 4.4, 8); // badan pesawat
});
// Satu pesawat terus mendarat lalu lepas landas lagi
const flyer = makePlane(0xf2b705);
function updateFlyer(t) {
  const u = (t % 36) / 36, z = 750 - u * 1600;
  const y = z > 220 ? (z - 220) * 0.2 : z < -80 ? (-80 - z) * 0.22 : 0;
  flyer.position.set(-540, y, z);
  flyer.rotation.set(z > 220 ? 0.05 : z < -80 ? -0.2 : 0, Math.PI, 0, 'YXZ');
}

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
/* ========== PERLUASAN PETA (v0.6) ========== */
const ground = (x0, x1, z0, z1, m, y = 0) => box(x1 - x0, 0.1, z1 - z0, m, (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2);
const wallOnly = (x0, x1, z0, z1) => addCollider({ x0, x1, z0, z1, h: 0 }); // penghalang air
const concrete = flat(0x9a9c9f);
ground(-600, 40, 300, 1000, M.grass);
ground(80, 520, 300, 1000, M.grass);
ground(300, 520, -300, 300, M.cityFloor);

// Sungai diteruskan ke selatan, dengan satu jembatan di z = 420
box(40, 0.2, 700, M.bank, 60, -5, 650);
box(1, 5, 700, M.bank, 39.5, -2.56, 650); box(1, 5, 700, M.bank, 80.5, -2.56, 650);
const riverSouth = new THREE.Mesh(new THREE.PlaneGeometry(40, 700), mat(0x2b86b8, { transparent: true, opacity: 0.9 }));
riverSouth.rotation.x = -Math.PI / 2; riverSouth.position.set(60, -2.4, 650); scene.add(riverSouth);
wallOnly(40, 80, 300, 411); wallOnly(40, 80, 429, 1000);
BRIDGES.push(420);
box(42, 1, 18, M.bridge, 60, -0.5, 420);
for (const s of [-8.6, 8.6]) {
  box(42, 1.2, 0.5, M.red, 60, 0.6, 420 + s);
  addCollider({ x0: 40, x1: 80, z0: 420 + s - 0.4, z1: 420 + s + 0.4, h: 1.2 });
}

/* ----- Pelabuhan Niaga ----- */
const PORT = { x0: 330, x1: 520, z0: -290, z1: -40 };
const seaFloor = mat(0x3a4a55);
box(180, 0.2, 1300, seaFloor, 610, -8, 350);
const sea = new THREE.Mesh(new THREE.PlaneGeometry(180, 1300), mat(0x1f6f9e, { transparent: true, opacity: 0.92 }));
sea.rotation.x = -Math.PI / 2; sea.position.set(610, -2.4, 350); scene.add(sea);
box(1, 8, 1300, concrete, 520.5, -4.05, 350); // tembok laut
wallOnly(520, 700, -300, -34); wallOnly(520, 700, -16, 1000); wallOnly(565, 700, -34, -16);
ground(330, 520, -290, -40, M.road, 0.03);
ground(490, 520, -290, -40, concrete, 0.06); // dermaga beton
for (let z = -282; z <= -46; z += 12) { cyl(0.45, 0.6, 0.9, M.dark, 518, 0.45, z, 8); box(0.6, 0.04, 8, M.yellow, 492, 0.12, z); }
// Dermaga kayu yang bisa dijalani
box(46, 0.5, 18, M.wood, 543, -0.25, -25);
for (let x = 524; x <= 565; x += 8) for (const z of [-33, -17]) { cyl(0.4, 0.4, 8, M.wood, x, -3.5, z, 8); box(0.3, 1, 0.3, M.wood, x, 0.5, z); }

// Pagar, dengan celah gerbang masuk (z=-240) dan keluar (z=-120)
const fence = (x0, x1, z0, z1) => {
  const along = x1 - x0 > z1 - z0, len = along ? x1 - x0 : z1 - z0;
  for (let t = 0; t <= len; t += 5) box(0.25, 2.2, 0.25, M.dark, along ? x0 + t : x0, 1.1, along ? z0 : z0 + t);
  for (const y of [1, 2]) box(along ? len : 0.15, 0.12, along ? 0.15 : len, M.metal, (x0 + x1) / 2, y, (z0 + z1) / 2);
  addCollider({ x0: x0 - 0.3, x1: x1 + 0.3, z0: z0 - 0.3, z1: z1 + 0.3, h: 2.2 });
};
for (const [a, b] of [[-290, -252], [-228, -132], [-108, -40]]) fence(330, 330, a, b);
fence(330, 494, -40, -40); fence(330, 520, -290, -290);
sign('PELABUHAN NIAGA', 24, 4, 329, 9, -180, -Math.PI / 2, '#0d3b66', '#ffffff');
for (const z of [-192, -168]) { box(0.6, 8, 0.6, M.dark, 329.6, 4, z); solid(329.6, z, 0.6, 0.6, 8); }
sign('MASUK', 7, 2, 329, 6, -256, -Math.PI / 2, '#146c43', '#ffffff');
sign('KELUAR', 7, 2, 329, 6, -136, -Math.PI / 2, '#8a1f1f', '#ffffff');
for (const z of [-256, -136]) box(0.3, 6, 0.3, M.dark, 329.4, 3, z);

// Tumpukan kontainer dan gudang
const boxColors = [M.red, M.blue, M.green, M.yellow, M.rust, M.white];
const stack = (x, z) => {
  const n = 1 + Math.floor(rand(0, 4));
  for (let k = 0; k < n; k++) box(12, 3, 3.4, pick(boxColors), x, 1.5 + k * 3.05, z);
  solid(x, z, 12, 3.4, n * 3);
};
for (const x of [350, 368, 432, 450]) for (const z of [-224, -215, -206, -188, -179, -170, -152, -143, -105, -96, -87, -69, -60]) if (x > 400 || z < -130) stack(x, z);
for (let x = 350; x <= 450; x += 17) stack(x, -270);
box(44, 11, 36, M.metal, 362, 5.5, -78); box(46, 1, 38, M.roof, 362, 11.5, -78); box(0.4, 6, 12, M.dark, 384.2, 3, -78);
solid(362, -78, 44, 36, 12);
sign('GUDANG 1', 16, 3, 384.5, 8.6, -78, Math.PI / 2, '#24354d', '#ffffff');

// Kapal kontainer
function ship(z, color) {
  const hull = mat(color);
  box(32, 8, 76, hull, 541, 1, z);
  const bow = new THREE.CylinderGeometry(16, 16, 8, 3); // haluan lancip
  bow.scale(1.1547, 1, 1); put(bow, hull, 541, 1, z + 46);
  box(32.4, 1.4, 76.4, M.red, 541, -1.6, z);
  box(30, 0.4, 76, M.roof, 541, 5.2, z);
  box(24, 13, 11, M.white, 541, 11.5, z - 30); box(30, 3, 7, M.white, 541, 19, z - 30);
  box(30.2, 1, 7.2, M.dark, 541, 19.4, z - 30); cyl(2, 2.4, 6, M.red, 541, 23.5, z - 32, 10);
  for (let dx = -12; dx <= 12; dx += 4) for (let dz = -18; dz <= 30; dz += 12) {
    const n = 1 + Math.floor(rand(0, 3));
    for (let k = 0; k < n; k++) box(3.6, 3, 11, pick(boxColors), 541 + dx, 6.9 + k * 3.05, z + dz);
  }
}
ship(-230, 0x1c2e4a); ship(-110, 0x4a1c22);

// Crane kontainer di dermaga, muatannya naik turun
const craneLoads = [];
for (const z of [-235, -165, -100]) {
  for (const x of [496, 514]) for (const dz of [-8, 8]) { box(1.4, 30, 1.4, M.yellow, x, 15, z + dz); solid(x, z + dz, 1.4, 1.4, 30); }
  for (const x of [496, 514]) box(1.2, 1.2, 17, M.yellow, x, 30, z);
  for (const dz of [-2.5, 2.5]) box(92, 1.6, 0.9, M.yellow, 524, 31, z + dz);
  box(7, 4, 7, M.white, 500, 34, z);
  const load = new THREE.Group(); scene.add(load);
  const cable = part(load, 0.15, 1, 0.15, M.dark, 0, 0, 0);
  const cargo = part(load, 3.6, 3, 11, pick(boxColors), 0, 0, 0);
  part(load, 3, 0.8, 3, M.dark, 0, 0, 0);
  craneLoads.push({ load, cable, cargo, z, phase: rand(0, 6) });
}
function updatePort(t) {
  for (const c of craneLoads) {
    const a = t * 0.22 + c.phase, x = 523 + Math.sin(a) * 20, drop = 8 + (Math.cos(a * 2) + 1) * 5;
    c.load.position.set(x, 30, c.z);
    c.cable.scale.y = drop; c.cable.position.y = -drop / 2; c.cargo.position.y = -drop - 1.5;
  }
}

/* ----- Jalan ke Kota Aregon dan lahannya ----- */
// Lahan siap bangun: tambahkan gedung Kota Aregon di daftar ini nanti
const CITY2 = { x0: -420, x1: 20, z0: 715, z1: 965 }, CITY2_LOTS = [];
ground(CITY2.x0, CITY2.x1, CITY2.z0, CITY2.z1, M.cityFloor, 0.01);
const cx = [-400, -280, -180, -80, 0], cz = [740, 840, 940];
for (let i = 0; i < cx.length - 1; i++) for (let j = 0; j < cz.length - 1; j++) {
  const x0 = cx[i] + 8, x1 = cx[i + 1] - 8, z0 = cz[j] + 8, z1 = cz[j + 1] - 8;
  if (x1 - x0 < 20) continue;
  ground(x0, x1, z0, z1, M.walk, 0.14); // trotoar
  ground(x0 + 5, x1 - 5, z0 + 5, z1 - 5, M.indFloor, 0.16); // tempat bangunan
  for (const x of [x0 + 5.5, x1 - 5.5]) for (const z of [z0 + 5.5, z1 - 5.5]) box(1, 0.3, 1, M.yellow, x, 0.3, z);
  CITY2_LOTS.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0 - 10, d: z1 - z0 - 10 });
}
for (const x of [-89, -71]) { box(1, 9, 1, M.metal, x, 4.5, 690); solid(x, 690, 1, 1, 9); }
sign('KOTA AREGON', 18, 4, -80, 10, 689.8, Math.PI, '#146c43', '#ffffff');
sign('KOTA AMERDOM', 18, 4, -80, 10, 690.2, 0, '#146c43', '#ffffff');
sign('KOTA AREGON LURUS', 14, 3, -96, 5, 405, Math.PI, '#146c43', '#ffffff');
box(0.4, 5, 0.4, M.metal, -96, 2.5, 405.3);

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
const LAMPU = {
  depanMati: mat(0xb9b7a8), belakangMati: mat(0x6e251d),
  depanNyala: new THREE.MeshBasicMaterial({ color: 0xfff6c8 }), belakangNyala: new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
  sorot: bahanCahaya(0xfff0b8, 0.6)
};
const geoSorot = new THREE.PlaneGeometry(5.5, 11).rotateX(-Math.PI / 2);
function pasangLampu(c, depan) { // lampu awalnya mati
  const kepala = c.g.children.filter(o => o.material === M.lamp), ekor = c.g.children.filter(o => o.material === M.red);
  kepala.forEach(o => o.material = LAMPU.depanMati); ekor.forEach(o => o.material = LAMPU.belakangMati);
  const sorot = new THREE.Mesh(geoSorot, LAMPU.sorot); sorot.position.set(0, 0.3, depan + 5); sorot.visible = false; c.g.add(sorot);
  c.lampu = { kepala, ekor, sorot, nyala: false };
  return c;
}
function setLampu(c, nyala) {
  const l = c.lampu;
  if (l.nyala === nyala) return;
  l.nyala = nyala; l.sorot.visible = nyala;
  l.kepala.forEach(o => o.material = nyala ? LAMPU.depanNyala : LAMPU.depanMati);
  l.ekor.forEach(o => o.material = nyala ? LAMPU.belakangNyala : LAMPU.belakangMati);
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
  return pasangLampu({ g, pos: g.position, heading, speed: 0 }, 2.2);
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
for (const [color, x, z, h] of [[0xffd34d, -180, 172, 0], [0xff2e88, -180, 188, 0], [0x1f6fd1, -345, -40, 0], [0xeeeeee, -345, 40, 0], [0xf2b705, -450, 60, Math.PI]]) {
  const c = makeCar(color, x, z, h); parked.push(c); cars.push(c);
}

for (const [x0, x1, z0, z1, n] of [[-240, -80, 420, 560, 3], [-280, -180, 740, 840, 2], [140, 440, 240, 420, 3]]) {
  const o = 3.5, pts = [[x0 - o, z0 - o], [x1 + o, z0 - o], [x1 + o, z1 + o], [x0 - o, z1 + o]];
  const lens = pts.map((p, i) => Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]));
  const total = lens.reduce((a, b) => a + b);
  for (let k = 0; k < n; k++) {
    const c = makeCar(pick([0xffffff, 0x444a55, 0xb8382e, 0x2d7dd2, 0xe09f3e]), 0, 0, 0);
    Object.assign(c, { pts, lens, total, s: total * k / n, cruise: rand(9, 13) });
    trafficPose(c); traffic.push(c); cars.push(c);
  }
}
/* ----- Kendaraan pertama: Sevian ----- */
const SEVIAN = { nama: 'Sevian', jenis: 'Sedan 4 pintu', maks: 180 / 3.6, akselerasi: 6 /* detik, 0-100 km/j */, kursi: 4 };
function makeSevian(color, x, z, heading) {
  const g = new THREE.Group(), paint = mat(color), glass = mat(0x1d2f45), chrome = mat(0xc9d2da);
  part(g, 2.3, 0.6, 5, paint, 0, 0.78, 0);             // badan bawah
  part(g, 2.22, 0.22, 1.5, paint, 0, 1.18, 1.7);       // kap mesin
  part(g, 2.22, 0.26, 1.1, paint, 0, 1.2, -1.92);      // bagasi
  part(g, 2.08, 0.7, 2.45, glass, 0, 1.43, -0.18);     // kaca kabin
  part(g, 2.12, 0.12, 2, paint, 0, 1.84, -0.25);       // atap
  for (const pz of [1.02, -0.18, -1.38]) part(g, 2.13, 0.7, 0.13, paint, 0, 1.43, pz); // tiang pintu
  for (const s of [-1.16, 1.16]) {
    for (const pz of [1.05, -0.18, -1.4]) part(g, 0.02, 0.55, 0.05, M.dark, s, 0.8, pz); // garis 4 pintu
    for (const pz of [0.15, -1.05]) part(g, 0.05, 0.08, 0.3, chrome, s, 0.98, pz);      // gagang
    part(g, 0.3, 0.2, 0.18, paint, s * 1.08, 1.22, 1.05);                               // spion
  }
  part(g, 1, 0.22, 0.06, M.dark, 0, 0.82, 2.51); part(g, 2.34, 0.2, 0.2, chrome, 0, 0.52, 2.46); part(g, 2.34, 0.2, 0.2, chrome, 0, 0.52, -2.46);
  for (const s of [-0.78, 0.78]) { part(g, 0.55, 0.18, 0.08, M.lamp, s, 0.92, 2.52); part(g, 0.55, 0.18, 0.08, M.red, s, 0.95, -2.52); }
  for (const wx of [-1.12, 1.12]) for (const wz of [-1.65, 1.65]) {
    const w = new THREE.Mesh(wheelGeo, M.dark); w.position.set(wx, 0.45, wz); g.add(w);
    part(g, 0.06, 0.4, 0.4, chrome, wx * 1.15, 0.45, wz);
  }
  g.position.set(x, 0, z); g.rotation.y = heading; scene.add(g);
  return pasangLampu({ g, pos: g.position, heading, speed: 0, model: SEVIAN }, 2.5);
}
for (const [color, x, z, h] of [[0x2456c9, -74, 34, 0], [0xf4f4f4, -172, 124, Math.PI / 2], [0x15171c, 250, -124, -Math.PI / 2], [0xb3202e, -84, 790, 0]]) {
  const c = makeSevian(color, x, z, h); parked.push(c); cars.push(c);
}
let riding = null; // { id, car } saat menjadi penumpang pemain lain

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
/* ----- NPC Polisi (baru wujud, belum mengejar) ----- */
let polisiBack = null; // tulisan di punggung seragam, dibuat sekali
function makePolice(female) {
  if (!polisiBack) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 40;
    const g = c.getContext('2d'); g.fillStyle = '#f4e7c3'; g.font = '900 30px sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('POLISI', 64, 22);
    polisiBack = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true });
  }
  const g = makePerson(0x9c8455), dark = mat(0x4a3726), gold = mat(0xf2c230, { emissive: 0x4a3800 }), hair = mat(0x1b120c);
  const [legL, legR, armL, armR] = g.userData.limbs;
  g.children[2].visible = false; // ganti topi biasa dengan topi dinas
  for (const leg of [legL, legR]) { leg.children[0].material = dark; part(leg, 0.32, 0.22, 0.44, M.dark, 0, -0.9, 0.06); }
  for (const arm of [armL, armR]) part(arm, 0.34, 0.4, 0.36, g.children[0].material, 0, -0.18, 0); // lengan seragam
  part(g, 0.66, 0.2, 0.66, dark, 0, 2.55, 0);       // topi
  part(g, 0.66, 0.07, 0.24, M.dark, 0, 2.48, 0.42); // lidah topi
  part(g, 0.16, 0.12, 0.04, gold, 0, 2.56, 0.34);
  part(g, 0.82, 0.14, 0.47, M.dark, 0, 1.06, 0);    // sabuk
  part(g, 0.14, 0.12, 0.04, gold, 0, 1.06, 0.25);
  part(g, 0.15, 0.18, 0.03, gold, -0.2, 1.67, 0.24); // lencana
  for (const x of [-0.3, 0.3]) part(g, 0.24, 0.08, 0.4, dark, x, 1.93, 0); // pundak
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.22), polisiBack);
  back.position.set(0, 1.62, -0.232); back.rotation.y = Math.PI; g.add(back);
  if (female) {
    part(g, 0.6, 0.5, 0.14, hair, 0, 2.2, -0.31);   // rambut belakang
    part(g, 0.3, 0.3, 0.3, hair, 0, 1.99, -0.42);   // sanggul
    for (const x of [-0.3, 0.3]) part(g, 0.08, 0.34, 0.34, hair, x, 2.27, -0.05);
    g.children[0].scale.x = 0.9;
  }
  g.userData.police = female ? 'wanita' : 'pria';
  return g;
}
// Polisi patroli: berkeliling di trotoar sekeliling blok, tidak menyeberang jalan
const patrols = [
  [-70.5, -9.5, 9.5, 110.5], [-150.5, -89.5, 9.5, 110.5], [-230.5, -169.5, -110.5, -9.5],
  [-70.5, -9.5, -230.5, -129.5], [-70.5, -9.5, 129.5, 230.5], [-150.5, -89.5, -110.5, -9.5],
  [-269.5, -250.5, 9.5, 110.5],                                   // tepi barat kota
  [-389.5, -290.5, 750.5, 829.5], [-169.5, -90.5, 750.5, 829.5], [-69.5, -10.5, 850.5, 929.5] // Kota Aregon
].map(([x0, x1, z0, z1], i) => {
  const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const g = makePolice(i % 2 === 1);
  const c = { g, pts, next: 1, phase: i };
  g.position.set(x0, 0, z0);
  return c;
});
function updatePolice(dt) {
  for (const c of patrols) {
    const p = c.g.position, [tx, tz] = c.pts[c.next];
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    const near = !inside && dist2D(p, player.g.position) < 1.8; // berhenti jika terhalang pemain
    if (!near) {
      const step = Math.min(d, 1.6 * dt);
      if (d > 0.05) { p.x += dx / d * step; p.z += dz / d * step; c.g.rotation.y = Math.atan2(dx, dz); c.phase += dt * 5; }
      else c.next = (c.next + 1) % c.pts.length;
    }
    swing(c.g, c.phase, near ? 0 : 0.5);
  }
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
  w.g.position.x = x; w.z0 = w.z; w.dir0 = w.dir; walkers.push(w);
}

// Menu dan online: dijalankan setelah game1.js dan game2.js selesai dimuat
addEventListener('DOMContentLoaded', () => {
'use strict';
const $ = id => document.getElementById(id);
const game = window.kotaSungai, net = window.KSNet;
if (!game) {
  $('boot').textContent = window.gameError || 'Game gagal dimuat. ' + (window.lastError || 'Muat ulang halaman.');
  const tab = name => { for (const t of ['offline', 'online', 'server', 'settings']) $('tab-' + t).hidden = t !== name; };
  for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => tab(b.dataset.tab);
  $('slots').innerHTML = [1, 2, 3, 4, 5, 6, 7].map(n => `<li><div><b>Slot ${n}</b><small>Belum bisa dimainkan</small></div></li>`).join('');
  return;
}

// Penyimpanan: localStorage, dengan cadangan di memori jika diblokir
const cache = {};
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)) ?? cache[k] ?? null; } catch { return cache[k] ?? null; } },
  set(k, v) { cache[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { delete cache[k]; try { localStorage.removeItem(k); } catch {} }
};
function el(tag, text, cls) { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
function button(text, fn, cls) { const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b; }
const say = text => { $('msg').textContent = text; };
// Konfirmasi dua klik (tanpa popup)
function confirmButton(text, fn) {
  const b = button(text, () => {
    if (b.dataset.armed) return fn();
    b.dataset.armed = 1; b.textContent = 'Yakin?';
    setTimeout(() => { delete b.dataset.armed; b.textContent = text; }, 3000);
  });
  return b;
}

/* ---------- Pengaturan ---------- */
const settings = Object.assign({ name: 'Pemain' + Math.floor(100 + Math.random() * 900), color: '#ffb000', quality: 'sedang', sens: 1, zoom: 11, minimap: true }, store.get('ks.settings'));
const fields = { name: 'oName', color: 'oColor', quality: 'oQuality', sens: 'oSens', zoom: 'oZoom', minimap: 'oMinimap' };
for (const [key, id] of Object.entries(fields)) $(id)[key === 'minimap' ? 'checked' : 'value'] = settings[key];
$('settingsForm').addEventListener('input', () => {
  for (const [key, id] of Object.entries(fields)) settings[key] = key === 'minimap' ? $(id).checked : $(id).value;
  settings.sens = +settings.sens; settings.zoom = +settings.zoom;
  store.set('ks.settings', settings); game.applySettings(settings);
});
$('settingsForm').onsubmit = e => e.preventDefault();
game.applySettings(settings);

/* ---------- Navigasi ---------- */
let current = null; // {type:'offline', slot, time} atau {type:'online', session}
let stopWatch = null;
function showTab(name) {
  for (const t of ['offline', 'online', 'server', 'settings', 'manage']) $('tab-' + t).hidden = t !== name;
  for (const b of document.querySelectorAll('[data-tab]')) b.toggleAttribute('aria-current', false), b.dataset.tab === name && b.setAttribute('aria-current', 'page');
  say('');
  stopWatch?.(); stopWatch = null;
  if (name === 'online') {
    shown = ''; $('servers').replaceChildren();
    $('netInfo').textContent = net.mode === 'firebase' ? 'Terhubung lewat Firebase.' :
      'Mode uji: Firebase belum diisi, jadi server hanya terlihat di browser ini. Buka game di dua tab untuk mencobanya.';
    stopWatch = net.watchServers(renderServers, e => say('Gagal memuat server: ' + e.message));
  }
  if (name === 'offline') renderSlots();
  if (name === 'manage') { rosterKey = ''; renderPlayers(); }
}

/* ---------- Kelola Server ---------- */
let rosterKey = '';
function duration(ms) {
  const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
  return h ? `${h} jam ${m} mnt` : m ? `${m} mnt ${t % 60} dtk` : `${t} dtk`;
}
function renderPlayers() {
  const s = current?.session;
  if (!s || $('tab-manage').hidden) return;
  const now = s.now ? s.now() : Date.now();
  const list = [{ me: true, name: settings.name.trim() || 'Pemain', since: s.since, host: s.owner },
    ...(current.players || []).slice().sort((a, b) => (a.since || 0) - (b.since || 0))];
  $('manageInfo').textContent = `${s.server.name}: ${list.length}/${s.server.max} pemain. ` +
    (s.owner ? 'Anda pemilik server. Pemain yang di-kick tidak bisa masuk lagi selama 5 menit.' : 'Hanya pemilik server yang bisa mengeluarkan pemain.');
  // daftar digambar ulang hanya jika pemainnya berubah, supaya tombol tetap bisa diklik
  const key = JSON.stringify(list.map(p => [p.id, p.name, p.host]));
  if (key !== rosterKey) {
    rosterKey = key;
    $('players').replaceChildren(...list.map(p => {
      const li = el('li'), info = el('div');
      info.append(el('b', String(p.name).slice(0, 24) + (p.me ? ' (Anda)' : '') + (p.host ? ' - Pemilik' : '')), el('small'));
      li.append(info);
      if (s.owner && !p.me) li.append(confirmButton('Kick', async () => {
        try { await s.kick(p.id); say(`${p.name} dikeluarkan.`); }
        catch { say('Kick gagal. Pastikan Rules database sudah diperbarui ke versi 0.9.'); }
      }));
      return li;
    }));
  }
  $('players').querySelectorAll('small').forEach((e, i) => {
    e.textContent = list[i]?.since ? 'Bermain selama ' + duration(now - list[i].since) : 'Lama bermain tidak diketahui';
  });
}
setInterval(renderPlayers, 1000);
for (const b of document.querySelectorAll('[data-tab]')) b.onclick = () => showTab(b.dataset.tab);

function openMenu() {
  if (!game.isPlaying()) return;
  save();
  game.lock(true);
  $('menu').hidden = false; $('resumeBar').hidden = false;
  $('manageTab').hidden = current.type !== 'online';
  $('resumeText').textContent = current.type === 'offline' ? `Offline, slot ${current.slot} (dijeda)` : `Online di ${current.session.server.name}`;
  showTab('settings');
}
function closeMenu() {
  stopWatch?.(); stopWatch = null;
  $('menu').hidden = true; game.lock(false); document.activeElement?.blur();
}
function quit() {
  save();
  current?.session?.leave();
  current = null;
  $('manageTab').hidden = true;
  game.stop(); clearChat();
  $('resumeBar').hidden = true; $('menu').hidden = false; $('chat').hidden = true;
  showTab('offline');
}
$('menuBtn').onclick = openMenu; $('resume').onclick = closeMenu; $('quit').onclick = quit;

/* ---------- Offline: 7 slot ---------- */
const slotKey = n => 'ks.slot.' + n;
function renderSlots() {
  $('slots').replaceChildren(...[1, 2, 3, 4, 5, 6, 7].map(n => {
    const d = store.get(slotKey(n)), li = el('li'), info = el('div');
    info.append(el('b', `Slot ${n}`), el('small', d ? `${d.place}, Rp${(d.state?.money ?? 360).toLocaleString('id-ID')}, dimainkan ${Math.floor(d.time / 60)} menit, ${new Date(d.saved).toLocaleString('id-ID')}` : 'Kosong'));
    li.append(info, button(d ? 'Muat' : 'Game baru', () => startOffline(n), 'primary'));
    if (d) li.append(confirmButton('Hapus', () => {
      if (current?.slot === n) quit();
      store.del(slotKey(n)); renderSlots();
    }));
    return li;
  }));
}
function startOffline(n) {
  if (current) quit();
  const d = store.get(slotKey(n));
  current = { type: 'offline', slot: n, time: d?.time || 0 };
  game.loadState(d?.state);
  game.play(false); closeMenu();
  $('session').textContent = `Offline, slot ${n}`;
  save();
}
function save() {
  if (current?.type !== 'offline') return;
  const state = game.getState();
  const ok = store.set(slotKey(current.slot), { state, time: current.time, saved: Date.now(), place: game.placeName(game.player.g.position) });
  if (!ok) $('session').textContent = 'Penyimpanan diblokir browser';
}
setInterval(() => {
  if (current?.type === 'offline' && $('menu').hidden && !document.hidden) { current.time += 1; if (current.time % 15 === 0) save(); }
}, 1000);
addEventListener('pagehide', () => { save(); current?.session?.leave(); });

/* ---------- Online ---------- */
let pending = null, joining = false, shown = '';
function renderServers(list) {
  // gambar ulang hanya jika berubah, supaya tombol tidak hilang saat diklik
  const next = JSON.stringify(list);
  if (next === shown) return;
  shown = next;
  if (!list.length) {
    const li = el('li'); li.append(el('div', 'Belum ada server.'), button('Buat server', () => showTab('server'), 'primary'));
    return $('servers').replaceChildren(li);
  }
  $('servers').replaceChildren(...list.map(s => {
    const li = el('li'), info = el('div');
    info.append(el('b', s.name), el('small', `${s.role}, ${s.count}/${s.max} pemain`));
    const b = button(s.count >= s.max ? 'Penuh' : 'Gabung', () => askPass(s), 'primary');
    b.disabled = s.count >= s.max;
    li.append(info, b); return li;
  }));
}
function askPass(server) {
  pending = server;
  $('joinName').textContent = server.name; $('joinPass').value = ''; $('joinError').textContent = '';
  $('joinDialog').showModal();
}
$('joinCancel').onclick = () => $('joinDialog').close();
$('joinForm').onsubmit = async e => {
  e.preventDefault();
  if (joining) return;
  joining = true; $('joinError').textContent = 'Menghubungkan...';
  try { await enter(pending.id, $('joinPass').value); $('joinDialog').close(); }
  catch (err) { $('joinError').textContent = err.message; }
  joining = false;
};
async function enter(id, pass) {
  if (current) quit();
  clearChat();
  let players = [], kicked = false;
  const onKicked = () => {
    kicked = true;
    if (!current?.session) return;
    quit(); showTab('online'); say('Anda dikeluarkan dari server oleh pemilik.');
  };
  const session = await net.join(id, pass, { name: settings.name.trim() || 'Pemain', color: settings.color }, {
    kicked: onKicked,
    players: list => {
      players = list; if (current?.session) current.players = list;
      game.setRemotes(list);
      if (!current?.session) return;
      const beda = list.filter(p => p.state && p.state.ver !== game.VERSI).map(p => p.name);
      $('session').textContent = `${current.session.server.name}: ${list.length + 1}/${current.session.server.max} pemain · v${game.VERSI}` +
        (beda.length ? `. PERINGATAN: ${beda.join(', ')} memakai versi lain, minta muat ulang halaman.` : '');
    },
    chat: m => addChat(m.name, m.text)
  });
  if (kicked) { session.leave(); throw new Error('Anda dikeluarkan dari server ini.'); }
  current = { type: 'online', session, players };
  game.loadState(null); game.setClock(session.now || Date.now); game.play(true); closeMenu();
  $('session').textContent = `${session.server.name}: 1/${session.server.max} pemain · v${game.VERSI}`;
}
setInterval(() => current?.session?.sendState(game.getState()), 120);
$('createForm').onsubmit = async e => {
  e.preventDefault();
  const data = { name: $('sName').value.trim(), pass: $('sPass').value, max: +$('sMax').value, role: $('sRole').value };
  if (data.name.length < 3) return say('Nama server minimal 3 huruf.');
  say('Membuat server...');
  try {
    const id = await net.createServer(data);
    e.target.reset();
    await enter(id, data.pass);
  } catch (err) { say('Gagal: ' + err.message); }
};

/* ---------- Chat ---------- */
function addChat(name, text) {
  const li = el('li'); li.append(el('b', String(name).slice(0, 24) + ': '), document.createTextNode(String(text).slice(0, 120)));
  $('chatLog').append(li);
  while ($('chatLog').children.length > 50) $('chatLog').firstChild.remove();
  $('chatLog').scrollTop = 1e9;
  if ($('chat').hidden) $('chatBtnHud').textContent = 'Chat (baru)';
}
function clearChat() { $('chatLog').replaceChildren(); $('chatBtnHud').textContent = 'Chat'; }
function toggleChat(open = $('chat').hidden) {
  $('chat').hidden = !open;
  if (open) {
    const on = current?.type === 'online';
    $('chatTitle').textContent = on ? 'Chat: ' + current.session.server.name : 'Chat';
    $('chatText').disabled = !on; $('chatForm').querySelector('button').disabled = !on;
    $('chatText').placeholder = on ? 'Tulis pesan' : 'Gabung server untuk chat';
    $('chatBtnHud').textContent = 'Chat';
    if (on) $('chatText').focus();
  } else document.activeElement?.blur();
}
$('chatBtn').onclick = $('chatBtnHud').onclick = () => toggleChat();
$('chatClose').onclick = () => toggleChat(false);
$('chatForm').onsubmit = e => {
  e.preventDefault();
  const text = $('chatText').value.trim();
  if (text && current?.session) current.session.sendChat(text);
  $('chatText').value = '';
};
$('hudButtons').addEventListener('click', () => { if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur(); });
addEventListener('keydown', e => {
  if ($('joinDialog').open) return;
  if (e.code === 'Escape') {
    if (!$('chat').hidden) toggleChat(false);
    else if (game.isPlaying()) $('menu').hidden ? openMenu() : closeMenu();
  } else if (e.code === 'KeyT' && game.isPlaying() && $('menu').hidden && !e.target.closest('input')) {
    e.preventDefault(); toggleChat(true);
  }
});

showTab('offline');
$('boot').hidden = true;
});

window.SIAP1 = true;
// ===== AKHIR game1.js =====
