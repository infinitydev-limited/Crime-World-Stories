// CRIME WORLD STORIES v10.5 - game2.js (jaringan dan jalannya permainan)
'use strict';

// Lapisan jaringan. Dua versi dengan fungsi yang sama:
//   watchServers(cb)                  -> daftar {id, name, role, max, count}
//   createServer({name,pass,max,role})
//   join(id, pass, profil, handler)   -> sesi {sendState, sendChat, leave}
(() => {
'use strict';
const MAX_PLAYERS = 30;
const clampMax = n => Math.max(2, Math.min(MAX_PLAYERS, Math.floor(n) || MAX_PLAYERS));
async function sha(text) {
  if (window.crypto?.subtle) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  let h = 5381; for (const c of text) h = (h * 33 ^ c.charCodeAt(0)) >>> 0;
  return 'x' + h.toString(16);
}
const uid = () => Math.random().toString(36).slice(2, 10);
const BAN = 5 * 60 * 1000; // pemain yang di-kick tidak bisa masuk lagi selama 5 menit
const BANNED = 'Anda dikeluarkan dari server ini. Coba lagi dalam 5 menit.';

/* ---------- MODE UJI: antar-tab di satu browser ---------- */
function localNet() {
  let memory = [];
  const read = () => { try { return JSON.parse(localStorage.getItem('ks.servers')) || []; } catch { return memory; } };
  const write = list => { memory = list; try { localStorage.setItem('ks.servers', JSON.stringify(list)); } catch {} };
  return {
    mode: 'uji',
    watchServers(cb) {
      const counts = {}, chans = new Map();
      const tick = () => {
        const list = read();
        for (const s of list) {
          if (!window.BroadcastChannel) break;
          let ch = chans.get(s.id);
          if (!ch) {
            ch = new BroadcastChannel('ks-' + s.id); chans.set(s.id, ch);
            ch.onmessage = e => { if (e.data.type === 'state') (counts[s.id] ||= new Map()).set(e.data.id, Date.now()); };
          }
        }
        for (const m of Object.values(counts)) for (const [k, t] of m) if (Date.now() - t > 3000) m.delete(k);
        cb(list.map(s => ({ ...s, count: counts[s.id]?.size || 0 })));
      };
      tick(); const timer = setInterval(tick, 1000);
      return () => { clearInterval(timer); chans.forEach(c => c.close()); };
    },
    async createServer({ name, pass, max, role }) {
      const id = uid();
      try { sessionStorage.setItem('ks.owner.' + id, '1'); } catch {}
      write([...read(), { id, name, role, max: clampMax(max), check: await sha(id + ':' + pass) }]);
      return id;
    },
    async join(id, pass, profile, on) {
      const server = read().find(s => s.id === id);
      if (!server) throw new Error('Server tidak ditemukan.');
      if (await sha(id + ':' + pass) !== server.check) throw new Error('ID server salah.');
      if (!window.BroadcastChannel) throw new Error('Browser ini tidak mendukung mode uji online.');
      let owner = false, bannedAt = 0;
      try { owner = !!sessionStorage.getItem('ks.owner.' + id); bannedAt = +sessionStorage.getItem('ks.kick.' + id) || 0; } catch {}
      if (Date.now() - bannedAt < BAN) throw new Error(BANNED);
      const me = uid(), since = Date.now(), peers = new Map(), ch = new BroadcastChannel('ks-' + id);
      let last = null, joined = false;
      const emit = () => on.players([...peers.values()]);
      const send = () => { if (joined && last) ch.postMessage({ type: 'state', id: me, ...profile, since, host: owner, state: last }); };
      ch.onmessage = e => {
        const d = e.data;
        if (d.type === 'state') { peers.set(d.id, { ...d, seen: Date.now() }); emit(); }
        else if (d.type === 'hello') send();
        else if (d.type === 'leave') { peers.delete(d.id); emit(); }
        else if (d.type === 'chat') on.chat(d);
        else if (d.type === 'kick') {
          if (d.id !== me) { peers.delete(d.id); emit(); return; }
          try { sessionStorage.setItem('ks.kick.' + id, Date.now()); } catch {}
          on.kicked();
        }
      };
      ch.postMessage({ type: 'hello' });
      await new Promise(r => setTimeout(r, 1200)); // dengarkan siapa saja yang sudah ada
      if (peers.size >= server.max) { ch.close(); throw new Error('Server penuh.'); }
      joined = true;
      const beat = setInterval(() => {
        send();
        for (const [k, p] of peers) if (Date.now() - p.seen > 5000) peers.delete(k);
        emit();
      }, 1000);
      return {
        server, owner, since,
        kick(target) { if (!owner) return; ch.postMessage({ type: 'kick', id: target }); peers.delete(target); emit(); },
        sendState(state) { last = state; send(); },
        sendChat(text) { const m = { type: 'chat', name: profile.name, text }; ch.postMessage(m); on.chat(m); },
        leave() { clearInterval(beat); ch.postMessage({ type: 'leave', id: me }); ch.close(); }
      };
    }
  };
}

/* ---------- MODE FIREBASE (Realtime Database) ---------- */
function firebaseNet(config) {
  const load = src => new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Firebase gagal dimuat.'));
    document.head.appendChild(s);
  });
  let ready = null;
  const init = () => ready ||= (async () => {
    for (const part of ['app', 'auth', 'database'])
      await load(`https://cdn.jsdelivr.net/npm/firebase@10.14.1/firebase-${part}-compat.js`);
    firebase.initializeApp(config);
    const { user } = await firebase.auth().signInAnonymously();
    return { db: firebase.database(), me: user.uid };
  })().catch(e => { ready = null; throw e; });

  return {
    mode: 'firebase',
    watchServers(cb, onError) {
      let stop = () => {}, stopped = false;
      init().then(({ db }) => {
        if (stopped) return;
        let servers = {}, slots = {};
        const emit = () => cb(Object.entries(servers).map(([id, s]) => ({ id, ...s, count: Object.keys(slots[id] || {}).length })));
        const a = db.ref('servers'), b = db.ref('slots');
        a.on('value', v => { servers = v.val() || {}; emit(); }, onError);
        b.on('value', v => { slots = v.val() || {}; emit(); }, onError);
        stop = () => { a.off(); b.off(); };
      }).catch(onError);
      return () => { stopped = true; stop(); };
    },
    async createServer({ name, pass, max, role }) {
      const { db, me } = await init();
      const ref = db.ref('servers').push();
      await ref.set({ name, role, max: clampMax(max), owner: me });
      await db.ref('secrets/' + ref.key).set(await sha(ref.key + ':' + pass));
      return ref.key;
    },
    async join(id, pass, profile, on) {
      const { db, me } = await init();
      const server = (await db.ref('servers/' + id).get()).val();
      if (!server) throw new Error('Server tidak ditemukan.');
      let offset = 0;
      const jam = db.ref('.info/serverTimeOffset');
      await new Promise(ok => { jam.on('value', v => { offset = v.val() || 0; ok(); }, () => ok()); setTimeout(ok, 3000); });
      const now = () => Date.now() + offset;
      const myKick = db.ref(`kicked/${id}/${me}`);
      const last = (await myKick.get().catch(() => null))?.val(); // aturan lama: diabaikan
      if (last && now() - last < BAN) throw new Error(BANNED);
      const member = db.ref(`members/${id}/${me}`);
      // Aturan database menolak penulisan jika password salah
      try { await member.set(await sha(id + ':' + pass)); } catch { throw new Error('ID server salah.'); }
      // Rebut satu dari sejumlah "max" kursi
      let slot = null;
      for (let n = 0; n < clampMax(server.max) && !slot; n++) {
        const ref = db.ref(`slots/${id}/${n}`);
        const r = await ref.transaction(v => (v === null || v === me ? me : undefined), undefined, false);
        if (r.committed) slot = ref;
      }
      if (!slot) throw new Error('Server penuh.');
      const mine = db.ref(`rooms/${id}/players/${me}`);
      slot.onDisconnect().remove(); mine.onDisconnect().remove();
      const players = db.ref(`rooms/${id}/players`), chat = db.ref(`rooms/${id}/chat`).limitToLast(30);
      players.on('value', v => on.players(Object.entries(v.val() || {}).filter(([k]) => k !== me).map(([k, p]) => ({ id: k, ...p, host: k === server.owner }))));
      chat.on('child_added', v => on.chat(v.val()));
      const since = now(), owner = server.owner === me;
      let out = false;
      myKick.on('value', v => { if (!out && v.val() && now() - v.val() < BAN) { out = true; on.kicked(); } }, () => {});
      return {
        server: { ...server, id }, owner, since, now,
        async kick(target) {
          await db.ref(`kicked/${id}/${target}`).set(firebase.database.ServerValue.TIMESTAMP);
          await db.ref(`rooms/${id}/players/${target}`).remove();
          const taken = (await db.ref(`slots/${id}`).get()).val() || {};
          for (const [n, who] of Object.entries(taken)) if (who === target) await db.ref(`slots/${id}/${n}`).remove();
        },
        sendState(state) { if (!out) mine.set({ ...profile, since, state }).catch(() => {}); },
        sendChat(text) { db.ref(`rooms/${id}/chat`).push({ uid: me, name: profile.name, text, at: firebase.database.ServerValue.TIMESTAMP }); },
        leave() { out = true; myKick.off(); players.off(); chat.off(); mine.remove().catch(() => {}); slot.remove().catch(() => {}); }
      };
    }
  };
}

window.KSNet = window.FIREBASE_CONFIG ? firebaseNet(window.FIREBASE_CONFIG) : localNet();
})();

/* ========== 6. INPUT ========== */
const VERSI = '10.5';
const START_MONEY = 360;
let money = START_MONEY;
const keys = {}, stick = { x: 0, y: 0 };
let playing = false, inputLocked = false, online = false, sens = 1, camYaw = Math.PI, camPitch = 0.32, camDist = 11, lastDrag = -10, clock = 0;
function press(code) {
  if (code === 'KeyE') toggleCar();
  if (code === 'KeyM') $('minimap').classList.toggle('big');
  if (code === 'KeyR') respawn();
}
addEventListener('keydown', e => {
  if (!playing || inputLocked || e.target.closest?.('input, select, textarea')) return;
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
  camYaw -= (e.clientX - drag.x) * 0.006 * sens;
  camPitch = Math.max(0.05, Math.min(1.2, camPitch + (e.clientY - drag.y) * 0.004 * sens));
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
/* ========== INTERIOR KASINO EMAS ========== */
const indoor = new THREE.Scene();
indoor.background = new THREE.Color(0x140a12);
indoor.add(new THREE.HemisphereLight(0xffe6c4, 0x4a2434, 0.95));
{ const l = new THREE.DirectionalLight(0xfff0d0, 0.3); l.position.set(10, 30, 20); indoor.add(l); }
const DOOR = { x: -189, z: 180 }, EXIT = { x: 0, z: 30.5 };
let inside = false;
const inWalls = [], wheels = [], strollers = [], signs = [];
const block = (x, z, w, d) => inWalls.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
const round = (x, z, r) => inWalls.push({ x, z, r });

function label(text, x, y, z, width = 8) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#1a0d22'; g.fillRect(0, 0, 512, 96);
  g.strokeStyle = '#d9a520'; g.lineWidth = 8; g.strokeRect(4, 4, 504, 88);
  g.fillStyle = '#ffd34d'; g.font = '900 52px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 52, 480);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
  s.scale.set(width * 0.7, width * 0.7 * 96 / 512, 1); s.position.set(x, y, z); indoor.add(s); signs.push(s);
  return s;
}
function npc(shirt, x, z, face, sitting) {
  const g = makePerson(shirt);
  indoor.add(g); g.position.set(x, 0, z); g.rotation.y = face;
  if (sitting) { g.position.y = -0.25; g.userData.limbs[0].rotation.x = g.userData.limbs[1].rotation.x = -Math.PI / 2; }
  else round(x, z, 0.45);
  return g;
}
const dealer = (x, z, face) => npc(0xf4f4f4, x, z, face);
const visitor = (x, z, face, sitting) => npc(pick([0xd9536f, 0x4ea8de, 0x80b918, 0x9d4edd, 0xe09f3e, 0x2a9d8f]), x, z, face, sitting);
const stool = (x, z) => { cyl(0.45, 0.45, 0.18, M.red, x, 0.75, z, 12); cyl(0.1, 0.25, 0.7, gold, x, 0.35, z, 8); };

{
  batches.clear(); // mulai kumpulan geometri baru khusus interior
  const carpet = flat(0x4c1736), lobbyFloor = flat(0xd8c7a4), barFloor = flat(0x3a2418), felt = flat(0x12704a),
    wall = flat(0x6b1f3a), trim = flat(0xd9a520), sofa = mat(0x2f4a7a), leaf = mat(0x2f8f4e), dark = mat(0x23161c);
  const floor = (x0, x1, z0, z1, m, y) => box(x1 - x0, 0.1, z1 - z0, m, (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2);
  floor(-24, 24, -32, 32, carpet, 0);
  floor(-24, 24, 18, 32, lobbyFloor, 0.02);
  floor(-24, -10, -32, 18, barFloor, 0.02);
  floor(-2.5, 2.5, 10, 32, flat(0xb01f2e), 0.04);
  // dinding luar
  for (const [x, z, w, d] of [[0, -32.5, 50, 1], [0, 32.5, 50, 1], [-24.5, 0, 1, 66], [24.5, 0, 1, 66]]) {
    box(w, 8, d, wall, x, 4, z); box(w + 0.1, 0.3, d + 0.1, trim, x, 6.5, z); block(x, z, w, d);
  }
  // pintu keluar
  box(7, 5.4, 0.2, trim, 0, 2.7, 31.95); box(5.8, 4.8, 0.2, M.dark, 0, 2.4, 31.85);

  /* Lobby */
  box(9, 1.3, 2, M.wood, 13, 0.65, 24); box(9.4, 0.15, 2.4, trim, 13, 1.38, 24); block(13, 24, 9, 2);
  npc(0x8a1f3a, 13, 21.8, 0);
  for (const [x, z] of [[-16, 27], [-16, 21]]) {
    box(6, 0.8, 2, sofa, x, 0.4, z); box(6, 1.2, 0.5, sofa, x, 1.1, z + (z > 24 ? 0.9 : -0.9)); block(x, z, 6, 2);
  }
  cyl(1, 1, 0.7, M.wood, -16, 0.35, 24, 16); round(-16, 24, 1);
  visitor(-17.5, 21.2, 0, true); visitor(11, 26.6, Math.PI);
  for (const [x, z] of [[-22, 30], [22, 30], [-8, 30], [8, 30], [-22, 19.5], [22, 19.5]]) {
    cyl(0.7, 0.5, 1, trim, x, 0.5, z, 10); cyl(0, 1.1, 2.4, leaf, x, 2.2, z, 8); round(x, z, 0.8);
  }
  for (const x of [-8, 8]) for (const z of [18, -8]) { cyl(0.7, 0.7, 7.5, trim, x, 3.75, z, 14); round(x, z, 0.75); }

  /* Bar & Lounge */
  box(1.4, 1.3, 16, M.wood, -18, 0.65, 6); box(1.8, 0.15, 16.4, trim, -18, 1.38, 6); block(-18, 6, 1.4, 16);
  for (const y of [1.4, 2.6, 3.8]) {
    box(0.8, 0.12, 14, M.wood, -23.6, y, 6);
    for (let z = 0; z <= 12; z += 0.9) cyl(0.14, 0.18, 0.7, pick([M.green, M.blue, M.red, M.yellow, M.white]), -23.6, y + 0.4, z, 8);
  }
  block(-23.4, 6, 1.2, 14);
  npc(0x111111, -20.5, 6, Math.PI / 2);
  for (let z = 0; z <= 12; z += 3) { stool(-16, z); round(-16, z, 0.45); }
  visitor(-16, 3, -Math.PI / 2, true); visitor(-16, 9, -Math.PI / 2, true);
  for (const z of [-14, -24]) {
    cyl(1.2, 1.2, 0.15, trim, -17, 0.8, z, 18); cyl(0.2, 0.4, 0.8, dark, -17, 0.4, z, 8); round(-17, z, 1.2);
    for (const s of [-1, 1]) {
      box(1.8, 0.8, 4, sofa, -17 + s * 3, 0.4, z); box(0.5, 1.2, 4, sofa, -17 + s * 3.9, 1.1, z); block(-17 + s * 3, z, 2.2, 4);
      visitor(-17 + s * 2.9, z + s, -s * Math.PI / 2, true);
    }
  }

  /* Roulette */
  for (const z of [4, -6]) {
    box(3.4, 1, 6.4, M.wood, 0, 0.5, z); box(3.6, 0.12, 6.6, felt, 0, 1.06, z); block(0, z, 3.6, 6.6);
    for (let k = 0; k < 12; k++) box(0.55, 0.03, 0.55, k % 2 ? M.red : M.dark, -0.65 + (k % 3) * 0.65, 1.14, z - 0.2 + Math.floor(k / 3) * 0.65);
    const wheel = new THREE.Group();
    for (let k = 0; k < 16; k++) wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 2, 1, false, k * Math.PI / 8, Math.PI / 8), k === 0 ? felt : k % 2 ? M.red : M.dark));
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 10), gold));
    wheel.position.set(0, 1.22, z - 1.8); indoor.add(wheel); wheels.push(wheel);
    dealer(-2.6, z - 1.5, Math.PI / 2);
    visitor(2.5, z - 1, -Math.PI / 2); visitor(2.5, z + 1.6, -Math.PI / 2); visitor(0, z + 4, Math.PI);
  }

  /* Blackjack */
  for (const x of [-5, 3.5]) {
    const top = new THREE.CylinderGeometry(3, 3, 0.2, 20, 1, false, -Math.PI / 2, Math.PI);
    put(top, felt, x, 1.05, -23);
    box(6, 0.2, 0.3, M.wood, x, 1.05, -23); box(1, 1, 1, M.wood, x, 0.5, -22); block(x, -21.6, 6, 3.2);
    for (let k = -1; k <= 1; k++) box(0.4, 0.04, 0.6, M.white, x + k * 1.6, 1.18, -21.5);
    dealer(x, -24.2, 0);
    for (let k = -1; k <= 1; k++) { const sx = x + k * 2.4, sz = -19.4 - Math.abs(k) * 0.8; stool(sx, sz); round(sx, sz, 0.45); if (k !== 0 || x < 0) visitor(sx, sz, Math.PI + k * 0.5, true); }
  }

  /* Poker Room: dinding rendah dengan pintu */
  for (const [x, z, w, d] of [[9, -21, 0.4, 22], [11.5, -10, 5, 0.4], [21, -10, 6, 0.4]]) {
    box(w, 2.4, d, M.wood, x, 1.2, z); box(w + 0.15, 0.15, d + 0.15, trim, x, 2.45, z); block(x, z, w, d);
  }
  for (const z of [-16, -26]) {
    const top = new THREE.CylinderGeometry(2.4, 2.4, 0.2, 24); top.scale(1.4, 1, 1);
    put(top, felt, 16.5, 1.05, z); cyl(0.6, 1, 1, M.wood, 16.5, 0.5, z, 12); block(16.5, z, 6.4, 4.2);
    for (let k = 0; k < 5; k++) box(0.4, 0.04, 0.6, M.white, 15.3 + k * 0.6, 1.18, z);
    dealer(16.5, z - 3, 0);
    for (const [dx, dz] of [[-4.2, 0], [4.2, 0], [-2, 3], [2, 3]]) { stool(16.5 + dx, z + dz); round(16.5 + dx, z + dz, 0.45); visitor(16.5 + dx, z + dz, Math.atan2(-dx, -dz), true); }
  }

  /* Slot Machine */
  for (const x of [13, 21]) {
    for (let z = -5; z <= 14; z += 3.2) for (const s of [-1, 1]) {
      const bx = x + s * 0.65;
      box(1.2, 2.3, 1.7, pick([M.red, M.blue, M.green, gold]), bx, 1.15, z);
      box(0.08, 0.7, 1.3, pick(neon), bx + s * 0.62, 1.6, z);
      box(0.08, 0.3, 1.3, trim, bx + s * 0.62, 2.1, z);
      cyl(0.12, 0.12, 0.25, pick(neon), bx, 2.45, z, 8);
      stool(x + s * 2.3, z);
      if (rand() < 0.35) visitor(x + s * 2.3, z, -s * Math.PI / 2, true);
    }
    block(x, 3, 2.6, 18.2);
  }
  flush(indoor);
}
label('LOBBY', 0, 6, 22, 7);
label('RESEPSIONIS', 13, 4, 24, 5);
label('BAR & LOUNGE', -18, 5.5, 6);
label('ROULETTE', 0, 5, 0, 6);
label('BLACKJACK', -1, 5, -23, 7);
label('POKER ROOM', 16.5, 5, -10, 7);
label('SLOT MACHINE', 17, 5.5, 5);
label('GAMING FLOOR', 0, 7.5, 12, 10);
label('KELUAR', 0, 6.2, 31, 4);
// penanda pintu masuk di luar
{ const s = label('MASUK (E)', DOOR.x, 5, DOOR.z, 6); scene.add(s); }
// pengunjung yang berjalan-jalan
for (const [x, z0, z1] of [[-6, -14, 16], [6, -16, 14], [-12, -28, 16], [5, 16, 29]]) {
  const g = visitor(x, z0, 0, true); g.position.y = 0; g.userData.limbs.forEach(l => l.rotation.x = 0);
  strollers.push({ g, z0, z1, dir: 1, phase: rand(0, 6) });
}

function pushIn(p, radius) {
  for (const c of inWalls) {
    let nx, nz, min;
    if (c.r !== undefined) { nx = c.x; nz = c.z; min = c.r + radius; }
    else { nx = Math.max(c.x0, Math.min(p.x, c.x1)); nz = Math.max(c.z0, Math.min(p.z, c.z1)); min = radius; }
    const dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
    if (d < min && d > 1e-6) { p.x += dx / d * (min - d); p.z += dz / d * (min - d); }
  }
  p.x = Math.max(-23.4, Math.min(23.4, p.x)); p.z = Math.max(-31.4, Math.min(31.4, p.z));
}
function setInside(v) {
  inside = v;
  (v ? indoor : scene).add(player.g);
}
function updateIndoor(dt) {
  for (const w of wheels) w.rotation.y += dt * 1.6;
  // papan nama memudar saat dekat supaya tidak menutupi pandangan
  for (const s of signs) s.material.opacity = Math.max(0.12, Math.min(1, (dist2D(s.position, player.g.position) - 6) / 6));
  for (const s of strollers) {
    const near = inside && dist2D(s.g.position, player.g.position) < 1.6;
    if (!near) { s.g.position.z += s.dir * 1.3 * dt; s.phase += dt * 4; }
    if (s.g.position.z > s.z1) s.dir = -1; else if (s.g.position.z < s.z0) s.dir = 1;
    s.g.rotation.y = s.dir > 0 ? 0 : Math.PI;
    swing(s.g, s.phase, near ? 0 : 0.45);
  }
}
function indoorCamera() {
  const p = player.g.position;
  const d = Math.max(7, Math.min(13, camDist)), pitch = Math.max(0.55, Math.min(1.2, camPitch + 0.3));
  camera.position.set(
    Math.max(-23, Math.min(23, p.x - Math.sin(camYaw) * Math.cos(pitch) * d)), 2 + Math.sin(pitch) * d,
    Math.max(-31, Math.min(31, p.z - Math.cos(camYaw) * Math.cos(pitch) * d)));
  camera.lookAt(p.x, 2, p.z);
}
function indoorName(p) {
  if (p.z > 18) return 'Kasino: Lobby';
  if (p.x > 9 && p.z < -10) return 'Kasino: Poker Room';
  if (p.x < -10) return 'Kasino: Bar & Lounge';
  if (p.x > 10) return 'Kasino: Slot Machine';
  if (p.z < -17) return 'Kasino: Blackjack';
  if (Math.abs(p.x) < 6 && p.z < 9) return 'Kasino: Roulette';
  return 'Kasino: Gaming Floor';
}

/* ----- Sinkronisasi NPC -----
   Saat online, posisi NPC dihitung dari jam server, jadi semua HP melihat NPC yang sama di tempat yang sama.
   Karena itu NPC tidak berhenti menunggu pemain saat online. Offline: NPC tetap berhenti seperti biasa. */
let jamServer = null; // fungsi waktu (ms) saat online
const EPOCH = Date.UTC(2026, 0, 1), KECEPATAN_NPC = 11;
traffic.forEach(c => c.s0 = c.s);
const mod = (a, n) => (a % n + n) % n;
function syncNpc(t) {
  for (const c of traffic) { c.s = mod(c.s0 + KECEPATAN_NPC * t, c.total); c.speed = KECEPATAN_NPC; c.wait = 0; trafficPose(c); }
  for (const w of walkers) { // bolak-balik antara z -235 dan 235
    const u = mod(w.z0 + 235 + w.dir0 * w.v * t, 940), maju = (u < 470) === (w.dir0 > 0);
    w.z = u < 470 ? u - 235 : 705 - u; w.dir = maju ? 1 : -1;
    w.g.position.z = w.z; w.g.rotation.y = maju ? 0 : Math.PI;
    swing(w.g, mod(t * w.v * 3, Math.PI * 2), 0.5);
  }
  patrols.forEach((c, i) => { // mengelilingi blok
    const sisi = c.pts.map((a, n) => { const b = c.pts[(n + 1) % 4]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });
    let d = mod(1.6 * t + i * 13, sisi.reduce((a, b) => a + b)), n = 0;
    while (d > sisi[n]) d -= sisi[n++];
    const a = c.pts[n], b = c.pts[(n + 1) % 4], f = d / sisi[n];
    c.g.position.set(a[0] + (b[0] - a[0]) * f, 0, a[1] + (b[1] - a[1]) * f);
    c.g.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]); c.next = (n + 1) % 4;
    swing(c.g, mod(t * 8, Math.PI * 2), 0.5);
  });
}

/* ----- Waktu dunia: 1 detik nyata = 1 menit game (sehari = 24 menit). Tidak ditampilkan. ----- */
const PAGI_AWAL = 7 * 60;
let waktu = PAGI_AWAL; // menit ke-0 sampai 1439
// [jam, langit, awan, warna matahari, kuat matahari, kuat cahaya sekitar]
const FASE = [
  [0,    0x0b1230, 0x2b3358, 0x8fa8ff, 0.16, 0.30],
  [4.5,  0x0b1230, 0x2b3358, 0x8fa8ff, 0.16, 0.30], // malam
  [6,    0xf3b58c, 0xffd9c2, 0xffb27a, 0.45, 0.48], // fajar
  [7,    0xb4d8f2, 0xfff4e8, 0xffedc8, 0.55, 0.58], // pagi
  [11,   0x8fc4f2, 0xffffff, 0xfffaf0, 0.58, 0.60], // siang
  [14.5, 0x8fc4f2, 0xffffff, 0xfffaf0, 0.58, 0.60],
  [16.5, 0xf2c078, 0xffe2b0, 0xffc46b, 0.60, 0.56], // sore
  [18,   0xd9694f, 0xf29a78, 0xff7a45, 0.40, 0.44], // senja
  [19.5, 0x0b1230, 0x2b3358, 0x8fa8ff, 0.16, 0.30], // malam
  [24,   0x0b1230, 0x2b3358, 0x8fa8ff, 0.16, 0.30]
].map(([jam, ...v]) => [jam * 60, ...v]);
const arahMatahari = new THREE.Vector3(60, 110, 40);
const awanMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.88, fog: false });
const awan = [];
{ // awan sama di semua HP (acakan sendiri)
  let biji = 91;
  const r = (a, b) => { biji = (biji * 16807) % 2147483647; return a + biji / 2147483647 * (b - a); };
  const geo = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 55; i++) {
    const g = new THREE.Group(), lebar = r(16, 34);
    for (const [dx, dy, skala] of [[0, 0, 1], [-0.55, -0.06, 0.62], [0.55, -0.04, 0.7], [0.08, 0.2, 0.55]]) {
      const m = new THREE.Mesh(geo, awanMat);
      m.scale.set(lebar * skala, lebar * 0.22 * skala, lebar * 0.6 * skala);
      m.position.set(lebar * dx, lebar * dy, r(-3, 3)); g.add(m);
    }
    g.position.set(r(-800, 800), r(75, 135), r(-500, 1200));
    g.userData = { x0: g.position.x, v: r(1.2, 2.6) };
    scene.add(g); awan.push(g);
  }
}
const bola = warna => { const m = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), new THREE.MeshBasicMaterial({ color: warna, fog: false })); scene.add(m); return m; };
const matahari = bola(0xfff1a8), bulan = bola(0xe8eeff);
const warnaA = new THREE.Color(), warnaB = new THREE.Color();
const campur = (target, a, b, f) => target.copy(warnaA.setHex(a)).lerp(warnaB.setHex(b), f);
function updateLangit(detik) {
  let i = 0;
  while (i < FASE.length - 2 && waktu >= FASE[i + 1][0]) i++;
  const a = FASE[i], b = FASE[i + 1], f = Math.max(0, Math.min(1, (waktu - a[0]) / (b[0] - a[0])));
  campur(scene.background, a[1], b[1], f); scene.fog.color.copy(scene.background);
  campur(awanMat.color, a[2], b[2], f);
  campur(sun.color, a[3], b[3], f);
  sun.intensity = a[4] + (b[4] - a[4]) * f;
  hemi.intensity = a[5] + (b[5] - a[5]) * f;
  const siang = waktu >= 6 * 60 && waktu < 18.5 * 60;
  const sudut = siang ? (waktu - 6 * 60) / (12.5 * 60) * Math.PI : ((waktu - 18.5 * 60 + 1440) % 1440) / (11.5 * 60) * Math.PI;
  arahMatahari.set(Math.cos(sudut) * 100, 30 + Math.sin(sudut) * 100, 40);
  matahari.visible = siang; bulan.visible = !siang;
  const benda = siang ? matahari : bulan;
  benda.position.set(camera.position.x + Math.cos(sudut) * 550, 40 + Math.sin(sudut) * 200, camera.position.z + 420);
  // lampu menyala otomatis pukul 18.00 sampai 06.00
  const malam = waktu >= 18 * 60 || waktu < 6 * 60;
  M.lamp.emissive.setHex(malam ? 0xffe58a : 0x000000);
  for (const f of facades) f.emissive.setHex(malam ? 0xffffff : 0x000000);
  cahayaLampu.visible = malam;
  cars.forEach((c, i) => setLampu(c, malam && (c === player.car || traffic.includes(c) || takenByOther(i)))); // hanya mobil yang ada pengemudinya
  for (const g of awan) g.position.x = mod(g.userData.x0 + g.userData.v * detik + 800, 1600) - 800;
}

/* ========== 7. LOGIKA ========== */
const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/* ----- Sinkronisasi kendaraan antar pemain -----
   Semua HP punya daftar mobil yang sama (urutan dan warnanya), jadi pemain lain menggerakkan mobil
   yang sama, bukan salinan. Mobil yang pernah dipakai diberi "klaim" [v, tag]; klaim terbaru yang berlaku.
   Posisinya ikut dikirim, sehingga mobil tetap ada setelah ditinggalkan, juga untuk pemain yang baru masuk. */
const takenByOther = i => [...remotes.values()].some(r => r.state.car === i);
const newer = (v, tag, c) => v > (c.v || 0) || (v === (c.v || 0) && tag > (c.tag || 0));
function leaveTraffic(c) {
  const i = traffic.indexOf(c);
  if (i >= 0) { traffic.splice(i, 1); parked.push(c); }
}
function claim(c) { c.v = (c.v || 0) + 1; c.tag = 1 + Math.floor(Math.random() * 1e9); }
function vehicleState() {
  const out = {};
  cars.forEach((c, i) => { if (c.v) out['c' + i] = [+c.pos.x.toFixed(2), +c.pos.z.toFixed(2), +c.heading.toFixed(3), c.v, c.tag]; });
  return out;
}
function applyVehicles(veh) {
  for (const [key, a] of Object.entries(veh || {})) {
    const c = cars[+key.slice(1)];
    if (!c || !Array.isArray(a) || !a.every(Number.isFinite) || !newer(a[3], a[4], c)) continue;
    if (player.car === c) { // pemain lain lebih dulu memakai mobil ini
      const p = player.g.position;
      p.set(p.x - Math.cos(c.heading) * 2.6, 0, p.z + Math.sin(c.heading) * 2.6); pushOut(p, 0.5);
      player.car = null; player.g.visible = true;
    }
    leaveTraffic(c);
    c.v = a[3]; c.tag = a[4]; c.speed = 0;
    c.pos.set(a[0], 0, a[1]); c.heading = c.g.rotation.y = a[2];
  }
}
const nearestCar = () => cars.filter((c, i) => !takenByOther(i) && dist2D(c.pos, player.g.position) < 4.5)
  .sort((a, b) => dist2D(a.pos, player.g.position) - dist2D(b.pos, player.g.position))[0];

function toggleCar() {
  const p = player.g.position;
  if (inside) { // keluar lewat pintu
    if (dist2D(p, EXIT) < 4.5) { setInside(false); p.set(DOOR.x + 2, 0, DOOR.z); camYaw = Math.PI / 2; player.g.rotation.y = camYaw; }
    return;
  }
  if (riding) return leaveRide();
  if (!player.car) { // ikut sebagai penumpang di Sevian pemain lain
    for (const [id, r] of remotes) {
      const car = r.state.car;
      if (!cars[car]?.model || dist2D(p, cars[car].pos) > 4.5) continue;
      if (ridersOf(car) >= SEVIAN.kursi - 1) return;
      riding = { id, car }; player.g.visible = false; player.vy = 0;
      return;
    }
  }
  if (!player.car && dist2D(p, DOOR) < 4.5) {
    setInside(true); p.set(EXIT.x, 0, EXIT.z - 2); player.vy = 0; camYaw = Math.PI; player.g.rotation.y = Math.PI;
    return;
  }
  if (player.car) {
    const c = player.car;
    if (Math.abs(c.speed) > 6) return; // terlalu kencang untuk turun
    c.speed = 0;
    // turun di sisi kanan; jika terhalang, coba sisi lain
    for (const side of [1, -1]) {
      p.set(c.pos.x - Math.cos(c.heading) * 2.4 * side, 0, c.pos.z + Math.sin(c.heading) * 2.4 * side);
      if (!pushOut(p, 0.5)) break;
    }
    claim(c); // kabarkan posisi parkir terakhir
    player.car = null; player.g.visible = true;
  } else {
    const c = nearestCar();
    if (!c) return;
    leaveTraffic(c); claim(c);
    c.speed = 0; player.car = c; player.g.visible = false; player.vy = 0;
  }
}
const ridersOf = car => [...remotes.values()].filter(r => !r.state.in && r.state.ride === car).length + (riding?.car === car ? 1 : 0);
function leaveRide() {
  const r = remotes.get(riding.id), p = player.g.position;
  const h = r?.state.h || 0;
  p.set(p.x - Math.cos(h) * 2.6, 0, p.z + Math.sin(h) * 2.6); pushOut(p, 0.5);
  riding = null; player.g.visible = true;
}
function updateRide() {
  const r = remotes.get(riding.id);
  if (!r || r.state.car !== riding.car) return leaveRide();
  const c = cars[riding.car];
  player.g.position.set(c.pos.x, 0, c.pos.z);
}
function respawn() {
  if (riding) { riding = null; player.g.visible = true; }
  if (inside) setInside(false);
  if (player.car) { player.car.speed = 0; claim(player.car); player.car = null; player.g.visible = true; }
  player.g.position.set(SPAWN.x, 0, SPAWN.z); camYaw = Math.PI; player.vy = 0;
}
const axis = (neg, pos) => (pos.some(k => keys[k]) ? 1 : 0) - (neg.some(k => keys[k]) ? 1 : 0);

function updateCar(c, dt) {
  const gas = axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) - stick.y;
  const steer = axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) - stick.x;
  const max = keys.ShiftLeft || keys.ShiftRight ? 38 : 28;
  if (c.model) {
    const m = c.model, kick = (100 / 3.6) / m.akselerasi; // m/detik kuadrat sampai 100 km/j
    if (gas * c.speed < 0) c.speed += gas * 30 * dt;      // rem
    else if (gas > 0) c.speed += gas * (c.speed < 100 / 3.6 ? kick : kick * 0.75) * dt;
    else if (gas < 0) c.speed += gas * 6 * dt;            // mundur
    else c.speed *= Math.exp(-0.3 * dt);
    if (keys.Space) c.speed *= Math.exp(-2.6 * dt);
    c.speed = Math.max(-10, Math.min(m.maks, c.speed));
  } else {
    c.speed += gas * (gas * c.speed < 0 ? 38 : 16) * dt;
    c.speed *= Math.exp(-(keys.Space ? 2.6 : gas ? 0.15 : 0.9) * dt);
    c.speed = Math.max(-10, Math.min(max, c.speed));
  }
  // setir lebih halus pada kecepatan tinggi
  const turn = Math.max(-1, Math.min(1, c.speed / 9)) / (1 + Math.max(0, Math.abs(c.speed) - 25) / 40);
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
  const run = keys.ShiftLeft || keys.ShiftRight, speed = inside ? (run ? 9 : 5) : run ? 13 : 6;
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
  if (inside) return pushIn(p, 0.5);
  pushOut(p, 0.5);
  for (const c of cars) {
    const d = dist2D(p, c.pos);
    if (d < 2 && d > 0.01) { p.x += (p.x - c.pos.x) / d * (2 - d); p.z += (p.z - c.pos.z) / d * (2 - d); }
  }
}

function updateTraffic(dt) {
  const obstacles = cars.concat(player.car || inside || riding ? [] : [{ pos: player.g.position }]);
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
  if (inside) return indoorCamera();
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
  sun.position.set(p.x + arahMatahari.x, arahMatahari.y, p.z + arahMatahari.z);
  sun.target.position.set(p.x, 0, p.z);
}

/* ========== 8. PETA KECIL DAN HUD ========== */
const mapBase = document.createElement('canvas'); mapBase.width = 1300; mapBase.height = 1300;
{
  const g = mapBase.getContext('2d');
  const rect = (x0, z0, x1, z1, c) => { g.fillStyle = c; g.fillRect(x0 + 600, z0 + 300, x1 - x0, z1 - z0); };
  rect(-300, -300, 40, 300, '#8f8d86'); rect(80, -300, 300, 0, '#a58f6d'); rect(80, 0, 300, 300, '#3f6b35');
  rect(-600, -300, -300, 300, '#5d8a48'); rect(-470, -170, -390, 170, '#a9adb3'); rect(-560, -290, -520, 290, '#2b2f36');
  for (const z of [-150, 150]) rect(-520, z - 9, -470, z + 9, '#2b2f36');
  rect(-600, 300, 520, 1000, '#5d8a48'); rect(300, -300, 520, 300, '#8f8d86'); rect(330, -290, 520, -40, '#6c7077');
  rect(520, -300, 700, 1000, '#1f6f9e'); rect(520, -34, 565, -16, '#8a6a45'); rect(40, 300, 80, 1000, '#2b86b8');
  rect(CITY2.x0, CITY2.z0, CITY2.x1, CITY2.z1, '#b3b0a6');
  for (const l of CITY2_LOTS) rect(l.x - l.w / 2, l.z - l.d / 2, l.x + l.w / 2, l.z + l.d / 2, '#d8cfb4');
  rect(CASINO.x0, CASINO.z0, CASINO.x1, CASINO.z1, '#c9c6bd');
  rect(park.x0, park.z0, park.x1, park.z1, '#5d9444'); rect(40, -300, 80, 300, '#2b86b8');
  for (const list of grid.values()) for (const c of list) if (c.r === undefined && c.h > 2) rect(c.x0, c.z0, c.x1, c.z1, '#585c66');
  for (const [a, b, c, d] of ROADS) rect(a - 7, b - 7, c + 7, d + 7, '#e8e6df');
}
const mini = $('minimap'), mg = mini.getContext('2d');
function drawMap() {
  const p = player.g.position, big = mini.classList.contains('big');
  const span = big ? 1300 : 180, k = 360 / span;
  const ox = big ? -600 : p.x - span / 2, oz = big ? -300 : p.z - span / 2;
  mg.fillStyle = '#16202e'; mg.fillRect(0, 0, 360, 360);
  mg.drawImage(mapBase, -(ox + 600) * k, -(oz + 300) * k, 1300 * k, 1300 * k);
  mg.fillStyle = '#ff5a4d';
  for (const c of cars) { mg.fillStyle = c.model ? '#22e0ff' : '#ff5a4d'; mg.fillRect((c.pos.x - ox) * k - 3, (c.pos.z - oz) * k - 3, c.model ? 8 : 6, c.model ? 8 : 6); }
  mg.fillStyle = '#3b82f6';
  for (const g of police.concat(patrols.map(c => c.g))) { mg.beginPath(); mg.arc((g.position.x - ox) * k, (g.position.z - oz) * k, 4, 0, 7); mg.fill(); }
  const h = player.car ? player.car.heading : player.g.rotation.y;
  mg.save(); mg.translate((p.x - ox) * k, (p.z - oz) * k); mg.rotate(Math.PI - h);
  mg.fillStyle = '#ffb000'; mg.strokeStyle = '#16202e'; mg.lineWidth = 3;
  mg.beginPath(); mg.moveTo(0, -13); mg.lineTo(9, 10); mg.lineTo(0, 5); mg.lineTo(-9, 10); mg.closePath();
  mg.stroke(); mg.fill(); mg.restore();
}
function placeName(p) {
  if (inside) return indoorName(p);
  if (p.x > 520) return p.x < 566 && p.z > -35 && p.z < -15 ? 'Dermaga' : 'Laut';
  if (p.x > PORT.x0 && p.z > PORT.z0 && p.z < PORT.z1) return p.x > 488 ? 'Dermaga' : 'Pelabuhan Niaga';
  if (p.x >= CITY2.x0 && p.x <= CITY2.x1 && p.z >= CITY2.z0) return 'Kota Aregon';
  if (p.z > 300) return p.x > 38 && p.x < 82 ? 'Jembatan Selatan' : p.x > -90 && p.x < -70 && p.z > 560 ? 'Jalan ke Kota Aregon' : 'Wilayah Pengembangan';
  if (p.x > 300) return 'Wilayah Timur';
  if (p.x < -515 && p.x > -565) return 'Landasan Udara';
  if (p.x < -305) return 'Bandara';
  if (p.x > CASINO.x0 && p.x < CASINO.x1 && p.z > CASINO.z0 && p.z < CASINO.z1) return 'Zona Kasino';
  if (p.x > RIVER.x0 - 2 && p.x < RIVER.x1 + 2) return BRIDGES.some(z => Math.abs(p.z - z) < 10) ? 'Jembatan Merah' : 'Tepi Sungai';
  if (p.x > RIVER.x1) return p.z < 0 ? 'Kawasan Industri' : 'Hutan Timur';
  if (p.x > park.x0 && p.x < park.x1 && p.z > park.z0 && p.z < park.z1) return 'Taman Kota';
  return 'Kota Amerdom';
}
function updateHud() {
  $('placeName').textContent = placeName(player.g.position);
  $('speed').hidden = !player.car;
  if (player.car) $('kmh').textContent = Math.round(Math.abs(player.car.speed) * 3.6);
  const atDoor = !player.car && dist2D(player.g.position, inside ? EXIT : DOOR) < 4.5;
  $('hint').textContent = atDoor ? (inside ? 'E: keluar dari kasino' : 'E: masuk Kasino Emas')
    : riding ? 'Penumpang. E: turun' : player.car ? 'E: turun dari mobil'
    : !inside && nearestCar() ? (nearestCar().model ? 'E: naik ' + nearestCar().model.nama : 'E: naik mobil')
    : !inside && [...remotes.values()].some(r => cars[r.state.car]?.model && dist2D(player.g.position, cars[r.state.car].pos) < 4.5) ? 'E: ikut sebagai penumpang' : '';
  const sv = riding ? riding.car : player.car?.model ? cars.indexOf(player.car) : -1;
  $('carInfo').textContent = sv >= 0 ? SEVIAN.nama : '';
  if (riding) { $('speed').hidden = false; $('kmh').textContent = Math.round((remotes.get(riding.id)?.speed || 0) * 3.6); }
  $('money').textContent = 'Rp' + money.toLocaleString('id-ID');
  const eButton = document.querySelector('#buttons [data-key=KeyE]'), eText = atDoor ? (inside ? 'Keluar' : 'Masuk') : 'Mobil';
  if (eButton.textContent !== eText) eButton.textContent = eText;
  $('minimap').style.visibility = inside ? 'hidden' : '';
  if (!inside) drawMap();
}

/* ========== 9. LOOP ========== */
const waterPos = water.geometry.attributes.position;
function step(dt, nyata = dt) {
  clock += dt;
  if (riding) updateRide(); else if (player.car) updateCar(player.car, dt); else if (playing) updateFoot(dt);
  const t = jamServer ? (jamServer() - EPOCH) / 1000 : null;
  updateIndoor(dt);
  if (t === null) {
    updateTraffic(dt);
    for (const w of walkers) {
      const near = !inside && Math.hypot(w.g.position.x - player.g.position.x, w.z - player.g.position.z) < 2;
      if (!near) { w.z += w.dir * w.v * dt; w.phase += w.v * dt * 3; }
      if (Math.abs(w.z) > 235) w.dir = -Math.sign(w.z);
      w.g.position.z = w.z; w.g.rotation.y = w.dir > 0 ? 0 : Math.PI;
      swing(w.g, w.phase, near ? 0 : 0.5);
    }
    updatePolice(dt);
  } else syncNpc(t);
  waktu = t === null ? (waktu + nyata) % 1440 : mod(t, 1440);
  updateLangit(t ?? clock);
  updateFlyer(t ?? clock); // pesawat, crane, dan kapal ikut jam yang sama
  updatePort(t ?? clock);
  updateGates(dt);
  neon.forEach((m, i) => m.color.setHSL((Math.floor(clock * 2) * 0.13 + i / 3) % 1, 1, 0.6));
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
  const nyata = Math.min(1, Math.max(0, (now - prev) / 1000)), dt = Math.min(0.05, nyata); prev = now;
  if (!playing || online || !inputLocked) step(dt, nyata); // offline: menu = jeda
  if (playing) updateHud();
  updateRemotes(dt);
  renderer.render(inside ? indoor : scene, camera);
});

/* ========== 10. ANTARMUKA UNTUK MENU DAN ONLINE ========== */
const initialCars = cars.map(c => ({ c, x: c.pos.x, z: c.pos.z, h: c.heading, s: c.s }));
const initialTraffic = traffic.slice(), initialParked = parked.slice();
function resetWorld() {
  for (const k in keys) keys[k] = false;
  traffic.splice(0, traffic.length, ...initialTraffic);
  parked.splice(0, parked.length, ...initialParked);
  for (const i of initialCars) {
    i.c.pos.set(i.x, 0, i.z); i.c.heading = i.h; i.c.g.rotation.y = i.h; i.c.speed = 0;
    if (i.s !== undefined) i.c.s = i.s;
  }
  respawn();
  for (const c of cars) c.v = c.tag = 0;
  for (const w of walkers) { w.z = w.z0; w.dir = w.dir0; }
  waktu = PAGI_AWAL;
}
function getState() {
  const p = player.g.position, c = player.car;
  return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), h: +(c ? c.heading : player.g.rotation.y).toFixed(3),
    yaw: +camYaw.toFixed(3), car: c ? cars.indexOf(c) : -1, in: inside ? 1 : 0, money, waktu: +waktu.toFixed(1), ride: riding ? riding.car : -1, veh: vehicleState(), ver: VERSI };
}
function loadState(st) {
  resetWorld();
  money = Number.isFinite(st?.money) && st.money >= 0 ? st.money : START_MONEY;
  if (Number.isFinite(st?.waktu)) waktu = mod(st.waktu, 1440);
  if (!st || !Number.isFinite(st.x) || !Number.isFinite(st.z)) return;
  player.g.position.set(st.x, 0, st.z); player.g.rotation.y = st.h || 0; camYaw = st.yaw ?? Math.PI;
  if (st.in) return setInside(true);
  const c = cars[st.car];
  if (c) {
    const i = traffic.indexOf(c);
    if (i >= 0) { traffic.splice(i, 1); parked.push(c); }
    c.pos.set(st.x, 0, st.z); c.heading = c.g.rotation.y = st.h || 0;
    player.car = c; player.g.visible = false;
  }
}

// Pemain lain (online)
/* ----- Pos penjaga dan palang pintu bandara ----- */
const police = []; // polisi pos
function makeGate(x, z, dir) { // dir: sisi luar gerbang (+1 timur, -1 barat)
  // pos penjaga
  part(scene, 3, 3, 3, mat(0xe8e6df), x - 2 * dir, 1.5, z + 9.8);
  part(scene, 3.05, 1, 2.2, mat(0x243447), x - 2 * dir, 2, z + 9.8);
  part(scene, 3.8, 0.35, 3.8, mat(0x2f6f9f), x - 2 * dir, 3.2, z + 9.8);
  solid(x - 2 * dir, z + 9.8, 3, 3, 3.4);
  sign('POS JAGA', 3, 0.8, x - 0.4 * dir, 2.9, z + 9.8, dir * Math.PI / 2, '#0d3b66', '#ffffff');
  const guard = makePolice(police.length % 2 === 1); // bergantian pria dan wanita
  police.push(guard);
  guard.position.set(x + 2 * dir, 0, z + 9.8); guard.rotation.y = dir * Math.PI / 2;
  addCollider({ x: x + 2 * dir, z: z + 9.8, r: 0.4, h: 2.5 });
  // tiang dan pembatas; celah sempit di sampingnya untuk pejalan kaki
  part(scene, 0.8, 1.6, 0.8, M.yellow, x, 0.8, z - 8);
  solid(x, z - 8, 0.8, 0.8, 1.6);
  part(scene, 0.6, 1.2, 2, M.white, x, 0.6, z - 11);
  solid(x, z - 11, 0.6, 2, 1.2);
  const arm = new THREE.Group();
  arm.position.set(x, 1.2, z - 7.6); scene.add(arm);
  for (let i = 0; i < 8; i++) part(arm, 0.25, 0.3, 1.9, i % 2 ? M.white : M.red, 0, 0, i * 1.9 + 0.95);
  const bar = { x0: x - 0.3, x1: x + 0.3, z0: z - 7.6, z1: z + 7.6, h: 1.4, off: false };
  addCollider(bar);
  return { x, z, arm, bar, angle: 0 };
}
const gates = [makeGate(-305, -120, 1), makeGate(-305, 120, 1), makeGate(330, -240, -1), makeGate(330, -120, -1)];
function updateGates(dt) {
  const vehicles = cars.map(c => c.pos);
  for (const g of gates) {
    const near = vehicles.some(p => Math.abs(p.x - g.x) < 20 && Math.abs(p.z - g.z) < 9);
    g.angle = Math.max(0, Math.min(1.45, g.angle + (near ? 4 : -1.2) * dt));
    g.arm.rotation.x = -g.angle;
    g.bar.off = g.angle > 0.8;
  }
}

const remotes = new Map();
function nameTag(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(16,26,40,.8)'; g.fillRect(0, 0, 256, 48);
  g.fillStyle = '#fff'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 25, 244);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
  s.scale.set(4, 0.75, 1); scene.add(s); return s;
}
function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  r.person.parent?.remove(r.person); r.tag.parent?.remove(r.tag); 
  remotes.delete(id);
}
function setRemotes(list) { // [{id, name, color, state}]
  const seen = new Set();
  for (const d of list) {
    const st = d.state;
    if (!st || !Number.isFinite(st.x) || !Number.isFinite(st.z)) continue;
    seen.add(d.id);
    let r = remotes.get(d.id);
    if (!r) {
      const color = /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#4ea8de';
      r = { color, person: makePerson(color), tag: nameTag(String(d.name).slice(0, 24)), phase: 0 };
      r.person.position.set(st.x, 0, st.z);
      remotes.set(d.id, r);
    }
    r.state = st;
    applyVehicles(st.veh);
  }
  for (const id of [...remotes.keys()]) if (!seen.has(id)) removeRemote(id);
}
function updateRemotes(dt) {
  for (const r of remotes.values()) {
    const st = r.state, driving = st.car >= 0 && !!cars[st.car];
    const host = st.in ? indoor : scene;
    if (r.person.parent !== host) { host.add(r.person, r.tag); r.person.position.set(st.x, 0, st.z); }
    const k = Math.min(1, dt * 10);
    const moved = Math.hypot(st.x - r.person.position.x, st.z - r.person.position.z);
    let obj = r.person;
    if (driving) {
      const c = cars[st.car], claimed = st.veh?.['c' + st.car];
      obj = c.g;
      // hanya pemegang klaim terbaru yang menggerakkan mobil
      if (claimed && claimed[3] === c.v && claimed[4] === c.tag && player.car !== c) {
        const bx = c.pos.x, bz = c.pos.z;
        c.pos.x += (st.x - c.pos.x) * k; c.pos.z += (st.z - c.pos.z) * k;
        c.heading += Math.atan2(Math.sin(st.h - c.heading), Math.cos(st.h - c.heading)) * k;
        c.g.rotation.y = c.heading;
        if (dt > 0) r.speed = (r.speed || 0) * 0.9 + Math.min(50, Math.hypot(c.pos.x - bx, c.pos.z - bz) / dt) * 0.1;
      }
      r.person.position.copy(c.pos);
    } else {
      obj.position.x += (st.x - obj.position.x) * k; obj.position.z += (st.z - obj.position.z) * k;
      obj.rotation.y += Math.atan2(Math.sin(st.h - obj.rotation.y), Math.cos(st.h - obj.rotation.y)) * k;
    }
    r.person.visible = !driving && !(st.ride >= 0);
    r.phase += dt * 10;
    swing(r.person, r.phase, moved > 0.15 ? 0.7 : 0);
    r.tag.visible = !(st.ride >= 0);
    r.tag.position.set(obj.position.x, 3.5, obj.position.z);
  }
}

function applySettings(o) {
  sens = o.sens; camDist = o.zoom;
  renderer.setPixelRatio(o.quality === 'rendah' ? 0.75 : o.quality === 'tinggi' ? Math.min(devicePixelRatio, 2) : 1);
  sun.castShadow = o.quality !== 'rendah';
  scene.fog.far = o.quality === 'rendah' ? 300 : o.quality === 'tinggi' ? 620 : 460;
  player.g.children[0].material.color.set(o.color);
  $('minimap').style.display = o.minimap ? '' : 'none';
  resize();
}

window.kotaSungai = {
  VERSI, police, patrols, SEVIAN, CITY2_LOTS, indoor, isInside: () => inside, gates, player, cars, step, renderer, scene, camera, keys, remotes,
  getState, loadState, resetWorld, setRemotes, applySettings, placeName,
  play(isOnline) { playing = true; online = isOnline; inputLocked = false; $('hud').hidden = false; },
  setClock(fn) { jamServer = fn; },
  setWaktu(m) { waktu = m; }, getWaktu: () => waktu,
  stop() { jamServer = null; playing = false; online = false; setRemotes([]); $('hud').hidden = true; resetWorld(); },
  lock(v) { inputLocked = v; if (v) { for (const k in keys) keys[k] = false; stick.x = stick.y = 0; } },
  isPlaying: () => playing,
  setCamera: (y, p, d) => { camYaw = y; camPitch = p; camDist = d; lastDrag = 1e9; }
};

window.SIAP2 = true;
// ===== AKHIR game2.js =====
