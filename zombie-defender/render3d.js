/* Last Gate Defender — 3D view.
   The game logic in game.js is unchanged: this draws the same world with three.js behind the 2D canvas,
   which keeps the HUD, health bars, labels and effects on top.
   Coordinates: game x -> 3D x, game y -> 3D z, height -> 3D y (1 unit = 1 game pixel). */
(() => {
'use strict';
const T = window.THREE, G = window.GAME;
const TILT = 40 * Math.PI / 180;               // camera leans back this far from looking straight down
const R3D = window.R3D = { flatScenery: true, troops: true, ok: false, cos: Math.cos(TILT), has: n => !!MODELS[n] };
if (!T || !G) return;
T.ColorManagement.legacyMode = false;      // hex colours are sRGB, like the 2D game

let renderer, scene, cam, sun, flashes = [], ground = null, lastBg = null, hq = null, trees = [];
const mats = {};
const mat = (c, o = {}) => mats[c + JSON.stringify(o)] || (mats[c + JSON.stringify(o)] = new T.MeshLambertMaterial(Object.assign({ color: c }, o)));

// ---------- instanced pools: one draw call per kind of part ----------
const dummy = new T.Object3D(), col = new T.Color();
class Pool {
  constructor(geo, max, color, shadow = true) {
    this.m = new T.InstancedMesh(geo, mat('#ffffff'), max);
    this.m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.m.castShadow = shadow; this.m.receiveShadow = true; this.m.frustumCulled = false;
    this.max = max; this.n = 0; this.color = color; scene.add(this.m);
  }
  add(x, y, z, ry, sx, sy, sz, c, rx = 0) {
    if (this.n >= this.max) return;
    dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    this.m.setMatrixAt(this.n, dummy.matrix); this.m.setColorAt(this.n, col.set(c || this.color)); this.n++;
  }
  end() { this.m.count = this.n; this.m.instanceMatrix.needsUpdate = true; this.m.instanceColor.needsUpdate = true; this.n = 0; }
}
let P = null;
function pools() {
  const box = () => new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const cap = new T.CapsuleGeometry(0.5, 1, 4, 10).translate(0, 1, 0);         // 1 wide, 2 tall, feet at 0
  const sph = new T.SphereGeometry(0.5, 12, 8);
  P = {
    body: new Pool(cap, 900), head: new Pool(sph, 900),
    armL: new Pool(new T.BoxGeometry(0.55, 0.12, 0.12).translate(0.3, 0, 0.21), 900),   // arms reach forward (+x)
    armR: new Pool(new T.BoxGeometry(0.55, 0.12, 0.12).translate(0.3, 0, -0.21), 900),
    gun: new Pool(new T.BoxGeometry(0.7, 0.12, 0.12).translate(0.45, 0, 0), 60),
    wall: new Pool(box(), 400), cap: new Pool(box(), 400), rubble: new Pool(box(), 400),
    spike: new Pool(new T.ConeGeometry(0.5, 1, 4).translate(0, 0.5, 0), 3000),
    gate: new Pool(box(), 40),
    tbase: new Pool(new T.CylinderGeometry(0.42, 0.5, 1, 14).translate(0, 0.5, 0), 120),
    thead: new Pool(box(), 120), tbar: new Pool(new T.BoxGeometry(1, 0.22, 0.22).translate(0.5, 0, 0), 240),
    pole: new Pool(new T.CylinderGeometry(0.5, 0.5, 1, 8).translate(0, 0.5, 0), 60), lamp: new Pool(sph, 60, '#7fe8ff', false),
    hut: new Pool(box(), 40), coin: new Pool(new T.CylinderGeometry(0.5, 0.5, 0.2, 12), 1500, '#ffc83a', false),
    nest: new Pool(new T.SphereGeometry(0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), 10, '#7a2a9a'),
    barrel: new Pool(new T.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0), 20, '#5a4a3a'),
    flame: new Pool(new T.ConeGeometry(0.5, 1, 8).translate(0, 0.5, 0), 20, '#ffa030', false),
    tBox: new Pool(box(), 6000), tSph: new Pool(new T.SphereGeometry(0.5, 10, 7), 900),
    tDome: new Pool(new T.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 900),
  };
  P.flame.m.material = new T.MeshBasicMaterial({ color: '#ffffff' });
  P.lamp.m.material = new T.MeshBasicMaterial({ color: '#ffffff' });
  P.coin.m.material = new T.MeshLambertMaterial({ color: '#ffffff', emissive: '#4a3000' });
}

function init() {
  const cv = document.getElementById('g3d'); if (!cv) return;
  try { renderer = new T.WebGLRenderer({ canvas: cv, antialias: true }); } catch (e) { return; }
  const PHONE = matchMedia('(pointer: coarse)').matches;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PHONE ? T.PCFShadowMap : T.PCFSoftShadowMap;   // soft shadows cost a lot on phones
  renderer.outputEncoding = T.sRGBEncoding;
  scene = new T.Scene(); scene.background = new T.Color('#33502a');
  cam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 8000);
  scene.add(new T.HemisphereLight(0xe6efff, 0x55663a, 0.65));
  sun = new T.DirectionalLight(0xfff0d0, 1.6); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 1.5;
  scene.add(sun, sun.target);
  // explosions and gunfire light up the ground around them (a fixed set of lights, so shaders never recompile)
  // phones get none: every point light adds work to every lit pixel, even when it is off
  for (let i = 0; i < (PHONE ? 0 : 4); i++) { const l = new T.PointLight(0xffb050, 0, 320, 1.4); scene.add(l); flashes.push(l); }
  pools();
  loadModels();
  // ground markings (roads arrows, pads, rings, infection): redrawn each frame into this texture
  const dc = document.createElement('canvas'); dc.width = 4; dc.height = 4;
  const dtex = new T.CanvasTexture(dc); dtex.encoding = T.sRGBEncoding;
  const dmesh = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ map: dtex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  dmesh.receiveShadow = true; dmesh.renderOrder = 1; scene.add(dmesh);
  R3D.dyn = { c: dc, x: dc.getContext('2d'), tex: dtex, mesh: dmesh };
  R3D.ok = true;
}

// the big painted ground (grass + roads) from the game's background canvas
function buildGround() {
  lastBg = G.bg;
  if (ground) { scene.remove(ground); ground.material.map.dispose(); ground.geometry.dispose(); }
  const tex = new T.CanvasTexture(G.bg); tex.encoding = T.sRGBEncoding; tex.anisotropy = 4;
  const w = G.MX1 - G.MX0, h = G.MY1 - G.MY0;
  ground = new T.Mesh(new T.PlaneGeometry(w, h).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ map: tex }));
  ground.position.set(G.MX0 + w / 2, 0, G.MY0 + h / 2); ground.receiveShadow = true; scene.add(ground);
  buildTrees();
}
function buildTrees() {
  for (const t of trees) scene.remove(t);
  trees = [];
  if (R3D.flatScenery) { treesVer = modelsVer; sceneryV = G.sceneryVer; return; }
  const sc = G.scenery, n = sc.length;
  const trunk = new T.InstancedMesh(new T.CylinderGeometry(0.08, 0.12, 1, 6).translate(0, 0.5, 0), mat('#6b4a2a'), n * 2);
  const crown = new T.InstancedMesh(new T.ConeGeometry(0.42, 1, 8).translate(0, 0.5, 0), mat('#3f7a32'), n * 4);
  const bush = new T.InstancedMesh(new T.IcosahedronGeometry(0.5, 1), mat('#4a8a3a'), n * 3);
  const rock = new T.InstancedMesh(new T.DodecahedronGeometry(0.5, 0), mat('#8d8f93'), n * 3);
  treesVer = modelsVer; sceneryV = G.sceneryVer;
  const mTree = modelInstances('tree', n * 2), mBush = modelInstances('bush', n), mRock = modelInstances('rock', n);
  let a = 0, b = 0, c = 0, d = 0;
  const put = (m, i, x, y, z, s, sy = s, ry = 0) => { dummy.position.set(x, y, z); dummy.rotation.set(0, ry, 0); dummy.scale.set(s, sy, s); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); };
  for (const t of sc) {
    const s = t.w, r = (t.x * 7.3 + t.y * 3.1) % 6.28;
    if ((t.k === 'tr_tree' || t.k === 'tr_trees') && mTree) { mTree.add(t.x, t.y, s * 1.15, r); if (t.k === 'tr_trees') mTree.add(t.x + 28, t.y + 12, s * 0.95, r + 1); continue; }
    if (t.k === 'tr_bushes' && mBush) { mBush.add(t.x, t.y, s * 0.35, r); continue; }
    if (t.k === 'tr_rocks' && mRock) { mRock.add(t.x, t.y, s * 0.3, r); continue; }
    if (t.k === 'tr_tree' || t.k === 'tr_trees') {
      const k = t.k === 'tr_trees' ? 2 : 1;
      for (let i = 0; i < k; i++) {
        const ox = k > 1 ? (i ? 26 : -24) : 0, oz = k > 1 ? (i ? 10 : -8) : 0, hh = s * (0.95 + 0.2 * ((r + i) % 1));
        put(trunk, a++, t.x + ox, 0, t.y + oz, s * 0.9, hh * 0.35);
        put(crown, b++, t.x + ox, hh * 0.22, t.y + oz, s * 0.62, hh * 0.55, r);
        put(crown, b++, t.x + ox, hh * 0.48, t.y + oz, s * 0.48, hh * 0.45, r);
        put(crown, b++, t.x + ox, hh * 0.72, t.y + oz, s * 0.32, hh * 0.32, r);
      }
    } else if (t.k === 'tr_bushes') { for (let i = 0; i < 3; i++) put(bush, c++, t.x + (i - 1) * 22, 10, t.y + (i % 2) * 10, s * 0.28, s * 0.2, r + i); }
    else { for (let i = 0; i < 2; i++) put(rock, d++, t.x + i * 20 - 10, 6, t.y + i * 8, s * (i ? 0.18 : 0.26), s * 0.18, r + i); }
  }
  // each region recolours its plants: dusty, snowy or dead
  const tt = G.theme && G.theme.tint3d;
  const tintMat = m => { const n = m.clone(); if (n.color) n.color.lerp(new T.Color(tt[0]), Math.min(0.92, tt[1] * 1.5)); if (n.emissive && new T.Color(tt[0]).getHSL({}).l > 0.7) n.emissive = new T.Color(tt[0]).multiplyScalar(0.3); return n; };
  if (tt) for (const mi of [mTree, mBush, mRock]) if (mi) for (const p of mi.parts) p.material = Array.isArray(p.material) ? p.material.map(tintMat) : tintMat(p.material);
  if (tt) for (const m of [crown, bush]) m.material = tintMat(m.material);
  for (const mi of [mTree, mBush, mRock]) if (mi) for (const p of mi.parts) { p.instanceMatrix.needsUpdate = true; scene.add(p); trees.push(p); }
  for (const [m, k] of [[trunk, a], [crown, b], [bush, c], [rock, d]]) { m.count = k; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.needsUpdate = true; scene.add(m); trees.push(m); }
  // keep a copy of every instance; each frame only the ones near the camera are drawn
  for (const m of trees) { const n = m.count, src = m.instanceMatrix.array; m.allM = src.slice(0, n * 16); m.allN = n; if (m.instanceColor) m.allC = m.instanceColor.array.slice(0, n * 3); }
  cullKey = '';
}

// the HQ: a stand-in command building that grows a storey for each shelter room restored
function drawHQ(g) {
  if (MODELS.hq) { if (hq) hq.visible = false; propModel(G.HQ, 'hq', G.HQ.x, G.HQ.y - 30, 200 + 12 * G.shelterCount()); return; }
  const floors = G.shelterCount();
  if (!hq || hq.floors !== floors) {
    if (hq) scene.remove(hq);
    hq = new T.Group(); hq.floors = floors;
    const add = (geo, c, x, y, z) => { const m = new T.Mesh(geo, mat(c)); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; hq.add(m); return m; };
    add(new T.BoxGeometry(170, 26, 130), '#8a8f96', 0, 13, 0);
    add(new T.BoxGeometry(150, 70, 110), '#d9d2bf', 0, 26 + 35, 0);
    for (let i = 0; i < floors; i++) add(new T.BoxGeometry(120, 34, 90), '#cfc6ae', 0, 96 + 17 + i * 34, 0);
    const top = 96 + floors * 34;
    add(new T.BoxGeometry(164, 12, 124), '#4f79a8', 0, top + 6, 0);
    add(new T.CylinderGeometry(3, 3, 70, 6), '#555', 50, top + 47, -30);
    add(new T.BoxGeometry(40, 24, 2), '#3f8fe0', 70, top + 70, -30);
    add(new T.BoxGeometry(40, 46, 6), '#3a2c22', 0, 23, 66);        // door
    hq.position.set(G.HQ.x, 0, G.HQ.y - 30); scene.add(hq);
  }
}

const ZCOL = { walker: '#5b6f8a', runner: '#a0503a', brute: '#5a5a40', wrecker: '#7a5a2a', exploder: '#d0a020', spitter: '#4a8a6a', boss: '#7a2030' };
const TCOL = { mg: '#3f6fb0', cannon: '#5a606b', gun: '#3f6fb0', laser: '#8a3fb0', missile: '#b04a3f', tesla: '#3fa0b0', sniper: '#6b5232', mortar: '#4b5a2a', light: '#d8c860', pill: '#a8aaae', watch: '#6b4a2a' };
const WALLC = [null, ['#c2a072', 26, '#a98a5c'], ['#6f8aa8', 52, '#9fb6cf'], ['#506c8c', 58, '#8fa9c4']];

function person(x, y, ang, walk, w, bodyC, headC, gun, base = 0) {
  const ry = -ang, bob = Math.abs(Math.sin(walk * 0.8)) * 0.05 * w + base;
  P.body.add(x, bob, y, ry, w * 0.5, w * 0.6, w * 0.38, bodyC);
  P.head.add(x, w * 1.3 + bob, y, ry, w * 0.36, w * 0.36, w * 0.36, headC);
  if (gun) P.gun.add(x, w * 0.85 + bob, y, ry, w, w, w, '#2a2d33');
  else { const sw = Math.sin(walk * 0.8) * 0.08 * w; P.armL.add(x, w * 0.92 + bob + sw, y, ry, w, w, w, headC); P.armR.add(x, w * 0.92 + bob - sw, y, ry, w, w, w, headC); }
}

// ---------- 3D troopers: your soldiers, the commander and the LT, built from boxes and spheres ----------
// look: { u: uniform, v: vest, p: trousers, hat: 'helmet' | 'beret' | 'cap', hc: hat colour, band }
const LOOKS = {
  green: { u: '#557a40', v: '#3c5a2e', p: '#4a6a38', hat: 'helmet', hc: '#4f7040' },
  desert: { u: '#b09068', v: '#8a6c48', p: '#a08058', hat: 'helmet', hc: '#a88a60' },
  grey: { u: '#80858c', v: '#5c6168', p: '#70757c', hat: 'helmet', hc: '#6a6f76' },
  teal: { u: '#3f8478', v: '#2c6258', p: '#387468', hat: 'helmet', hc: '#356f64' },
  elite: { u: '#e4e8ee', v: '#c8ced6', p: '#d6dbe2', hat: 'helmet', hc: '#26262c' },
  commander: { u: '#34363e', v: '#24262c', p: '#2c2e34', hat: 'beret', hc: '#c41e2c', band: '#ffd24a' },
  lt: { u: '#2c3f80', v: '#22336a', p: '#263872', hat: 'cap', hc: '#1c2850', band: '#ffd24a' },
};
function trooper(x, z, ang, walk, h, lk, fire, moving, base = 0) {
  const L = LOOKS[lk] || LOOKS.green, ca = Math.cos(ang), sa = Math.sin(ang), ry = -ang;
  const W = (fx, fz) => [x + fx * ca - fz * sa, z + fx * sa + fz * ca];
  const B = (fx, fz, y, lx, ly, lz, c, rx = 0) => { const [px, pz] = W(fx * h, fz * h); P.tBox.add(px, y * h + base, pz, ry, lx * h, ly * h, lz * h, c, rx); };
  const sw = moving ? Math.sin(walk * 1.6) * 0.09 : 0, bob = moving ? Math.abs(Math.sin(walk * 1.6)) * 0.025 : 0, rec = fire ? -0.05 : 0;
  // legs and boots, striding
  for (const [sd, k] of [[0.075, 1], [-0.075, -1]]) { B(sw * k, sd, 0.05, 0.11, 0.38, 0.1, L.p); B(sw * k + 0.03, sd, 0, 0.17, 0.07, 0.11, '#22201c'); }
  // body: torso, vest, belt, backpack
  B(0, 0, 0.42 + bob, 0.2, 0.3, 0.3, L.u); B(0.02, 0, 0.47 + bob, 0.22, 0.2, 0.31, L.v); B(0.01, 0, 0.42 + bob, 0.21, 0.04, 0.31, '#3a2a1a');
  B(-0.14, 0, 0.47 + bob, 0.1, 0.22, 0.22, L.v);
  if (L.band && lk === 'lt') for (const sd of [0.15, -0.15]) B(0, sd, 0.71 + bob, 0.1, 0.02, 0.05, L.band);
  // arms forward holding the rifle
  for (const sd of [0.17, -0.12]) B(0.06 + rec, sd, 0.56 + bob, 0.24, 0.08, 0.08, L.u);
  B(0.12 + rec, 0.02, 0.58 + bob, 0.5, 0.06, 0.05, '#2a2d33'); B(0.04 + rec, 0.02, 0.53 + bob, 0.08, 0.08, 0.05, '#6a4a2a');
  // head and hat
  const [hx, hz] = W(0.01 * h, 0); P.tSph.add(hx, (0.84 + bob) * h + base, hz, ry, 0.2 * h, 0.2 * h, 0.2 * h, '#e0b48a');
  if (L.hat === 'helmet') { P.tDome.add(hx, (0.86 + bob) * h + base, hz, ry, 0.25 * h, 0.2 * h, 0.25 * h, L.hc); B(0, 0, 0.85 + bob, 0.25, 0.025, 0.25, L.hc); }
  else if (L.hat === 'beret') { const [bx, bz] = W(0, 0.03 * h); P.tSph.add(bx, (0.935 + bob) * h + base, bz, ry, 0.24 * h, 0.07 * h, 0.22 * h, L.hc); B(0.09, -0.05, 0.92 + bob, 0.02, 0.03, 0.03, L.band); }
  else { P.tDome.add(hx, (0.9 + bob) * h + base, hz, ry, 0.23 * h, 0.1 * h, 0.23 * h, L.hc); B(0, 0, 0.89 + bob, 0.22, 0.035, 0.22, L.band); B(0.1, 0, 0.885 + bob, 0.08, 0.015, 0.18, '#0c0c10'); }
}
// a row of sandbags along a line (centre x,z, direction a, length len), n bags, 2 courses high
function bags(x, z, a, len, n, y0 = 0, hgt = 2) { const ca = Math.cos(a), sa = Math.sin(a), st = len / n;
  for (let r = 0; r < hgt; r++) for (let i = 0; i < n; i++) { const f = -len / 2 + st * (i + 0.5 + (r % 2) * 0.5); if (f > len / 2) continue; P.tBox.add(x + ca * f, y0 + r * 11, z + sa * f, -a, st * 0.96, 11, 17, (i + r) % 3 ? '#c4a872' : '#b09460'); } }
function bagRing(x, z, R, n, y0 = 0, hgt = 2) { for (let r = 0; r < hgt; r++) for (let i = 0; i < n; i++) { const a = (i + (r % 2) * 0.5) / n * 6.283; P.tBox.add(x + Math.cos(a) * R, y0 + r * 11, z + Math.sin(a) * R, -a + Math.PI / 2, 2 * Math.PI * R / n * 0.95, 11, 16, (i + r) % 3 ? '#c4a872' : '#b09460'); } }
const roleLook = s => s.chief ? 'elite' : s.home && s.home.ob ? 'desert' : 'green';
function moved(u) { const m = u.l3x != null && Math.hypot(u.x - u.l3x, u.y - u.l3y) > 0.4; u.l3x = u.x; u.l3y = u.y; return m; }
let gNow = 0; const firing = u => u.shotT != null && gNow - u.shotT < 0.09;

// ---------- stage 2: your own 3D models (.glb) replace the stand-ins ----------
// Put files in models/ and list their names in models/models.json, e.g. ["zombie_walker", "tower_mg", "tree"].
// Characters: animation clips are found by name (walk, run, attack/punch/bite, shoot/fire, idle, death/die).
// Models face +Z (the glTF default; Mixamo and Blender's front view both export that way).
// Turrets: the part that turns must be an object whose name starts with "head".
const CHAR_H = { zombie: 1.5, boss: 1.4, soldier: 72, hero: 80 };   // zombies: times their size; people: game units
const MAX_ANIMATED = 160;                                          // more than this on screen fall back to stand-ins
const MODELS = {};
let sceneryV = 0, modelsVer = 0, treesVer = -1, lastT = 0, frameNo = 0;
function prepModel(name, gl) {
  const root = gl.scene;
  root.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (o.isSkinnedMesh) o.frustumCulled = false; } });
  root.updateMatrixWorld(true);
  // measure: animated meshes by their skinned vertices (their node scale can be anything after FBX round trips)
  const box = new T.Box3(), v = new T.Vector3();
  root.traverse(o => {
    if (o.isSkinnedMesh) { o.skeleton.update(); const pos = o.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 3000)); for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i); o.boneTransform(i, v); box.expandByPoint(v.applyMatrix4(o.matrixWorld)); } }
    else if (o.isMesh) box.expandByObject(o);
  });
  const size = box.getSize(new T.Vector3()), c = box.getCenter(new T.Vector3());
  root.position.sub(new T.Vector3(c.x, box.min.y, c.z));          // stand it on the ground, centred
  MODELS[name] = { root, clips: gl.animations || [], h: size.y || 1, w: Math.max(size.x, size.z) || 1 };
  modelsVer++;
}
function loadModels() {
  if (!T.GLTFLoader) return;
  const L = new T.GLTFLoader(), data = window.MODEL_DATA;
  // textures inside the model become data: images (some pages block the blob: links three.js would use)
  L.register(parser => ({ name: 'dataImages', loadTexture(i) {
    const tex = parser.json.textures[i], src = parser.json.images[tex.source];
    if (!src || src.bufferView == null) return null;
    return parser.getDependency('bufferView', src.bufferView).then(buf => new Promise((res, rej) => {
      const u8 = new Uint8Array(buf); let b = ''; for (let k = 0; k < u8.length; k += 0x8000) b += String.fromCharCode.apply(null, u8.subarray(k, k + 0x8000));
      const img = new Image();
      img.onload = () => { const t = new T.Texture(img); t.flipY = false; t.wrapS = t.wrapT = T.RepeatWrapping; t.needsUpdate = true; res(t); };
      img.onerror = rej; img.src = 'data:' + (src.mimeType || 'image/png') + ';base64,' + btoa(b);
    }));
  } }));
  const fail = n => e => console.warn('model ' + n + ' failed to load', e);
  // packed models (data: links) are decoded here instead of fetched, for the same reason
  const one = n => {
    const d = data && data[n];
    if (!d) return L.load('models/' + n + '.glb', gl => prepModel(n, gl), undefined, fail(n));
    const bin = atob(d.slice(d.indexOf(',') + 1)), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    L.parse(u8.buffer, '', gl => prepModel(n, gl), fail(n));
  };
  const go = names => names.forEach(one);
  if (data) go(Object.keys(data));
  else fetch('models/models.json').then(r => r.ok ? r.json() : []).then(go).catch(() => {});
}
const CLIP = { walk: /walk/i, run: /run|sprint/i, attack: /attack|punch|bite|hit|swipe/i, shoot: /shoot|fire|firing|aim/i, idle: /idle|stand|breath/i, death: /death|die|dying|dead/i };
const live = new Map();          // game object -> its model on screen
function inst(key, name) {
  let I = live.get(key);
  if (!I || I.name !== name) {
    if (I) drop(key, I);
    const M = MODELS[name], obj = M.clips.length ? T.SkeletonUtils.clone(M.root) : M.root.clone(true);
    const holder = new T.Group(); holder.add(obj);
    const mats = [];
    obj.traverse(o => { if (o.isMesh) { o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.emissive) mats.push(m); }); } });
    let head = null; obj.traverse(o => { if (!head && /^head/i.test(o.name) && !o.isBone) head = o; });
    I = { name, M, holder, mats, head, h0: head ? head.rotation.y : 0, mixer: M.clips.length ? new T.AnimationMixer(obj) : null, acts: {}, cur: null, lx: null, lz: null, n: instN++ };
    scene.add(holder); live.set(key, I);
  }
  I.seen = frameNo; return I;
}
function play(I, want, fallback) {
  if (!I.mixer) return;
  let k = want, clip = I.M.clips.find(c => CLIP[k].test(c.name));
  if (!clip && fallback) for (k of fallback) { clip = I.M.clips.find(c => CLIP[k].test(c.name)); if (clip) break; }
  if (!clip) clip = I.M.clips[0];
  if (I.cur === clip.name) return;
  const a = I.acts[clip.name] || (I.acts[clip.name] = I.mixer.clipAction(clip));
  if (k === 'death') { a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; }
  a.reset().fadeIn(0.18).play();
  if (I.cur && I.acts[I.cur]) I.acts[I.cur].fadeOut(0.18);
  I.cur = clip.name;
}
function drop(key, I) { scene.remove(I.holder); I.holder.traverse(o => { if (o.isSkinnedMesh && o.skeleton.dispose) o.skeleton.dispose(); }); I.mats.forEach(m => m.dispose()); live.delete(key); }
function place(I, x, z, ang, height, hit) {
  const s = height / I.M.h;
  I.holder.position.set(x, 0, z); I.holder.scale.setScalar(s);
  if (ang != null) I.holder.rotation.y = Math.PI / 2 - ang;
  const e = hit ? 0.55 : 0; for (const m of I.mats) m.emissive.setScalar(e);
  // moving = faster than 10 units a second of game time (not per frame: slow zombies and 120 Hz screens would flicker)
  if (I.lx == null || gNow < I.lt) { I.lx = x; I.lz = z; I.lt = gNow; I.mv = true; }
  else if (gNow - I.lt >= 0.12) { I.mv = Math.hypot(x - I.lx, z - I.lz) / (gNow - I.lt) > 10; I.lx = x; I.lz = z; I.lt = gNow; }
  return I.mv;
}
let animated = 0, instN = 0;
// a zombie, soldier or hero drawn with its model; false = no model, use the stand-in
function charModel(key, name, x, z, ang, height, hit, shooting, runs) {
  if (!MODELS[name] || animated >= MAX_ANIMATED) return false;
  animated++;
  const I = inst(key, name), moved = place(I, x, z, ang, height, hit);
  if (moved) play(I, runs ? 'run' : 'walk', ['walk', 'run']); else play(I, shooting ? 'shoot' : name.startsWith('zombie') ? 'attack' : 'idle', ['idle', 'walk']);
  I.dead = false; return true;
}
function towerModel(s, a, k) {
  const nm = MODELS['tower_' + s.type] ? 'tower_' + s.type : s.type === 'gun' && MODELS.tower_mg ? 'tower_mg' : null;   // early machine guns use the mg model
  if (!nm) return false;
  const I = inst(s, nm); place(I, s.x, s.y, null, 110 * k, s.hitT > 0);
  if (I.head) I.head.rotation.y = I.h0 + Math.PI / 2 - a; else I.holder.rotation.y = Math.PI / 2 - a;
  I.holder.visible = true; return true;
}
function propModel(key, name, x, z, width, ry = 0) {
  if (!MODELS[name]) return false;
  const I = inst(key, name), s = width / I.M.w;
  I.holder.position.set(x, 0, z); I.holder.scale.setScalar(s); I.holder.rotation.y = ry; return true;
}
// after drawing: run animations, play death animations for zombies that just died, clear the rest away
function sweep() {
  const now = performance.now(), dt = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0); lastT = now;
  for (const [key, I] of live) {
    if (I.seen !== frameNo) {
      if (!I.dead && key.hp != null && key.hp <= 0 && I.M.clips.some(c => CLIP.death.test(c.name))) { I.dead = true; I.dieT = 2.2; play(I, 'death'); for (const m of I.mats) m.emissive.setScalar(0); }
      if (I.dead && (I.dieT -= dt) > 0) { I.seen = frameNo; if (I.dieT < 0.5) I.holder.position.y = -(1 - I.dieT / 0.5) * 0.4 * I.M.h * I.holder.scale.y; }   // lies there, then sinks away
      else { drop(key, I); continue; }
    }
    // phones: each model animates every other frame, half of them at a time
    if (I.mixer) { I.adt = (I.adt || 0) + dt; if (quality < 1 || I.dead || (I.n + frameNo) & 1) { I.mixer.update(I.adt); I.adt = 0; } }
  }
  animated = 0; frameNo++;
}
// trees, bushes and rocks from models: one instanced draw per mesh part
function modelInstances(name, n) {
  const M = MODELS[name]; if (!M) return null;
  const parts = []; M.root.updateMatrixWorld(true);
  const inv = new T.Matrix4().copy(M.root.parent ? M.root.parent.matrixWorld : new T.Matrix4()).invert();
  M.root.traverse(o => { if (o.isMesh && !o.isSkinnedMesh) { const geo = o.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld)); const m = new T.InstancedMesh(geo, o.material, n); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; parts.push(m); } });
  return { M, parts, add(x, z, height, ry, len) { const s = height / M.h; dummy.position.set(x, 0, z); dummy.rotation.set(0, ry, 0); dummy.scale.set(len ? len / M.w : s, s, s); dummy.updateMatrix(); for (const p of parts) if (p.count < p.instanceMatrix.count) p.setMatrixAt(p.count++, dummy.matrix); } };
}

// ---------- quality: phones start lower; if frames get slow, drop to cheaper settings ----------
// 0: sharp + soft 2048 shadows, 1: 1024 shadows, 2: no shadows, lower resolution
let quality = matchMedia('(pointer: coarse)').matches ? 1 : 0, slow = 0, ftLast = 0, lastR = null, lastDpr = 1;
try { const q = new URLSearchParams(location.search).get('q'); if (q != null) quality = +q; } catch (e) {}
function applyQuality() {
  sun.castShadow = quality < 2;
  const sz = quality ? 1024 : 2048;
  if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  if (lastR) { renderer.setPixelRatio(Math.min(lastDpr, quality === 0 ? 1.5 : quality === 1 ? 1 : 0.8)); renderer.setSize(lastR.width, lastR.height); }
}
function watchSpeed() {
  const now = performance.now(), ft = ftLast ? now - ftLast : 16; ftLast = now;
  if (ft > 250 || quality >= 2) return;              // a pause or tab switch, or already lowest
  slow = ft > 30 ? slow + 1 : Math.max(0, slow - 2);
  if (slow > 45) { quality++; slow = 0; applyQuality(); }
}
R3D.setQuality = q => { quality = q; applyQuality(); };
R3D.info = () => { const r = renderer.info.render; const m = {}; scene.traverse(o => { if (o.isMesh && o.visible) { const n = (o.count != null ? o.count : 1) * ((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3); const k = (o.name || (o.parent && o.parent.name) || o.geometry.type) + '#' + (o.count != null ? o.count : 1) + 'x' + Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3); m[k] = (m[k] || 0) + n; } }); return JSON.stringify({ calls: r.calls, tris: r.triangles, top: Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => k + ':' + Math.round(v)) }); };
R3D.layout = (r, dpr) => {
  if (!renderer) return;
  const cv = renderer.domElement;
  cv.style.position = 'fixed'; cv.style.left = r.left + 'px'; cv.style.top = r.top + 'px';
  lastR = r; lastDpr = dpr; applyQuality();
};
// a canvas laid over the visible ground; game.js draws its ground markings into it
let GK = 0.7, gFrame = 0;
R3D.groundSkip = () => quality >= 1 && (gFrame++ & 1) === 1;
R3D.groundCtx = (ox, oy, vw, vh) => {
  GK = quality >= 1 ? 0.5 : 0.7; R3D.dyn.fresh = true;
  const D = R3D.dyn, w = Math.ceil(vw * GK), h = Math.ceil(vh * GK);
  if (D.c.width !== w || D.c.height !== h) { D.c.width = w; D.c.height = h; D.tex.dispose(); }
  D.x.setTransform(1, 0, 0, 1, 0, 0); D.x.clearRect(0, 0, w, h);
  D.x.setTransform(GK, 0, 0, GK, -ox * GK, -oy * GK);
  D.mesh.position.set(ox + vw / 2, 0.5, oy + vh / 2); D.mesh.scale.set(vw, 1, vh);
  return D.x;
};

// walls, gates and coins from models (when given): instanced, refilled every frame
const dynMI = {};
function dyn(name, n) {
  if (!MODELS[name]) return null;
  let d = dynMI[name];
  if (!d || d.ver !== modelsVer) { if (d) d.mi.parts.forEach(p => scene.remove(p)); d = dynMI[name] = { ver: modelsVer, mi: modelInstances(name, n) }; d.mi.parts.forEach(p => scene.add(p)); }
  return d.mi;
}
function endDyn() { for (const k in dynMI) for (const p of dynMI[k].mi.parts) p.instanceMatrix.needsUpdate = true; }
function resetDyn() { for (const k in dynMI) for (const p of dynMI[k].mi.parts) p.count = 0; }
// lay copies of a wall model end to end along a wall section (models are long along their x axis)
function wallModel(name, q, height, rise) {
  const mi = dyn(name, 1500); if (!mi) return false;
  const hz = q.w >= q.h, L = hz ? q.w : q.h, tile = mi.M.w * height / mi.M.h, n = Math.max(1, Math.round(L / tile)), step = L / n;   // each piece stretched to fill exactly its share: no holes, no spilling into gateways
  for (let i = 0; i < n; i++) mi.add(hz ? q.x + step * (i + 0.5) : q.x + q.w / 2, hz ? q.y + q.h / 2 : q.y + step * (i + 0.5), height * rise, hz ? 0 : Math.PI / 2, step + 2);
  return true;
}
let cullKey = '';
function cullTrees(ox, oy, vw, vh) {
  const k = Math.round(ox / 80) + ',' + Math.round(oy / 80) + ',' + Math.round(vw / 80); if (k === cullKey) return; cullKey = k;
  const x0 = ox - 260, x1 = ox + vw + 260, z0 = oy - 200, z1 = oy + vh + 520;
  for (const m of trees) {
    if (!m.allM) continue; const A = m.allM, D = m.instanceMatrix.array, C = m.allC, DC = m.instanceColor && m.instanceColor.array; let n = 0;
    for (let i = 0; i < m.allN; i++) { const x = A[i * 16 + 12], z = A[i * 16 + 14]; if (x < x0 || x > x1 || z < z0 || z > z1) continue; for (let q = 0; q < 16; q++) D[n * 16 + q] = A[i * 16 + q]; if (C && DC) for (let q = 0; q < 3; q++) DC[n * 3 + q] = C[i * 3 + q]; n++; }
    m.count = n; m.instanceMatrix.needsUpdate = true; if (C && DC) m.instanceColor.needsUpdate = true;
  }
}
R3D.render = (g, ox, oy, vw, vh) => {
  gNow = g.time;
  watchSpeed(); resetDyn();
  if (G.bg !== lastBg) buildGround();
  else if (treesVer !== modelsVer || sceneryV !== G.sceneryVer) buildTrees();
  cullTrees(ox, oy, vw, vh);
  if (R3D.dyn.fresh) { R3D.dyn.tex.needsUpdate = true; R3D.dyn.fresh = false; }
  // camera: orthographic, tilted back, centred on the middle of the visible ground
  const tx = ox + vw / 2, tz = oy + vh / 2, ah = G.H / G.ZOOM;
  cam.left = -vw / 2; cam.right = vw / 2; cam.top = ah / 2; cam.bottom = -ah / 2; cam.updateProjectionMatrix();
  cam.position.set(tx, 3000 * Math.cos(TILT), tz + 3000 * Math.sin(TILT)); cam.lookAt(tx, 0, tz);
  sun.position.set(tx - 700, 1300, tz + 500); sun.target.position.set(tx, 0, tz - 100); sun.target.updateMatrixWorld();
  const sc = sun.shadow.camera, ext = Math.max(vw, vh) * 0.75; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 10; sc.far = 4000; sc.updateProjectionMatrix();
  const inView = (x, y, m = 200) => x > ox - m && x < ox + vw + m && y > oy - m && y < oy + vh + 400;

  drawHQ(g);
  // walls: sandbags/fence at first, then steel, then spiked
  for (const q of G.SECTIONS) {
    if (!G.secLive(q)) continue;
    const cx = q.x + q.w / 2, cz = q.y + q.h / 2;
    if (!inView(cx, cz, 300)) continue;
    if (!g.walls.has(q.id)) { P.rubble.add(cx, 0, cz, 0, q.w, 7, q.h, '#6a6560'); continue; }
    const lvl = q.ob ? Math.max(g.wallLvl, (G.obOf(q.ob) || { lvl: 1 }).lvl) : g.wallLvl, W = WALLC[Math.min(3, lvl)];
    const rise = Math.min(1, (g.wallPop[q.id] || 0) / 0.5) || 1, hp = g.wallHp[q.id], hit = hp && hp.hitT > 0;
    if (wallModel('wall' + (lvl > 1 ? lvl : ''), q, W[1] + 8, rise) || (lvl > 1 && wallModel('wall', q, W[1] + 8, rise))) continue;
    P.wall.add(cx, 0, cz, 0, q.w, W[1] * rise, q.h, hit ? '#ffffff' : W[0]);
    P.cap.add(cx, W[1] * rise, cz, 0, q.w + 2, 4, q.h + 2, lvl === 1 ? '#8f939a' : W[2]);
    if (lvl === 1) P.cap.add(cx, W[1] * rise, cz, 0, q.w, 22, Math.min(q.h, 3) || 3, '#9aa3ab');     // fence mesh above the sandbags
    if (lvl >= 3) { const L = Math.max(q.w, q.h), n = Math.floor(L / 14), hz = q.w >= q.h; for (let i = 0; i < n; i++) P.spike.add(hz ? q.x + 7 + i * 14 : cx, W[1] + 4, hz ? cz : q.y + 7 + i * 14, 0.785, 8, 14, 8, '#d8dee6'); }
  }
  for (const gid in g.gates) {
    if (!G.gateUp(gid) || G.linkOpen(gid)) continue;
    const Q = G.GATES[gid], el = g.gates[gid].electric;
    // a gate that reads as a gate: two posts, steel doors with hazard stripes that swing open for your people
    const hz = Q.w >= Q.h, L = hz ? Q.w : Q.h, D = hz ? Q.h : Q.w, cx = Q.x + Q.w / 2, cz = Q.y + Q.h / 2, hit = g.gates[gid].hitT > 0;
    const fr = (g.soldiers || []).concat([g.hero, g.lt, g.car].filter(Boolean)).some(u => u && !u.dead && (u.hp == null || u.hp > 0) && Math.abs(u.x - cx) < (hz ? 70 : 90) && Math.abs(u.y - cz) < (hz ? 90 : 70));
    const G2 = g.gates[gid]; G2.open3 = Math.max(0, Math.min(1, (G2.open3 || 0) + (fr ? 0.08 : -0.05)));
    const at = (a, b) => hz ? [cx + a, cz + b] : [cx + b, cz + a];
    for (const sd of [-1, 1]) { const [px, pz] = at(sd * (L / 2 + 8), 0); P.tbase.add(px, 0, pz, 0, 26, 84, 26, '#5d6168'); P.cap.add(px, 84, pz, 0, 30, 8, 30, '#ffcc33'); }
    const sign = (hz ? 0 : Math.PI / 2), [sx, sz] = at(0, 0); P.cap.add(sx, 92, sz, sign, L + 40, 10, 8, '#2a2d33'); P.cap.add(sx, 92, sz, sign, L * 0.6, 11, 9, '#ffcc33');
    for (const sd of [-1, 1]) {
      // each door turns on its post; open, it lies back along the wall
      const sw = G2.open3 * 1.45 * sd, hw = L / 4, [hx, hz2] = at(sd * L / 2, 0), base = hz ? 0 : Math.PI / 2, ang = base + (hz ? -sw : sw);
      const dx = Math.cos(ang) * -sd * hw, dz = -Math.sin(ang) * -sd * hw, c = hit ? '#ffffff' : el ? '#2b6f96' : '#4a505a';
      P.gate.add(hx + dx, 0, hz2 + dz, ang, L / 2 - 4, 58, Math.max(6, D * 0.35), c);
      for (let k = 0; k < 3; k++) P.cap.add(hx + dx, 14 + k * 16, hz2 + dz, ang, L / 2 - 4, 5, Math.max(7, D * 0.35) + 1, k % 2 ? '#1c1c1c' : '#ffcc33');
    }
  }
  if (g.wallLvl <= 1) for (const [bx, by] of G.BARRELS) { P.barrel.add(bx, 0, by, 0, 18, 26, 18); P.flame.add(bx, 26, by, 0, 13, 20 * (1 + 0.2 * Math.sin(g.time * 14 + bx)), 13); }
  // towers, supply posts, barracks, weapon table
  for (const s of g.structs) {
    if (!inView(s.x, s.y)) continue;
    if (s.broken) { P.rubble.add(s.x, 0, s.y, 0.4, 60, 12, 46, '#5d5a56'); continue; }
    if (s.kind === 'tower') {
      const l = s.lvl || 1, k = 1 + 0.08 * (l - 1), a = s.aim == null ? (s.ang || -1.57) : s.aim, c = TCOL[s.type] || '#3f6fb0', kick = (s.kick || 0) * 4;
      if (towerModel(s, a, k)) continue;
      if (s.type === 'sniper') {
        // raised sandbag nest under a camouflage net; the marksman aims a long rifle
        const hit = s.hitT > 0; P.tbase.add(s.x, 0, s.y, 0, 70, 60, 70, hit ? '#ffffff' : '#7a6a52'); bagRing(s.x, s.y, 34, 10, 60, 2);
        for (const [ox, oz] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) P.pole.add(s.x + ox, 60, s.y + oz, 0, 4, 62, 4, '#4a3a22');
        P.spike.add(s.x, 118, s.y, 0.785, 96, 20, 96, '#4f6a34');
        trooper(s.x, s.y, a, 0, 64, 'green', firing(s) || (s.kick || 0) > 0.3, false, 60); P.tbar.add(s.x + Math.cos(a) * 14 - Math.cos(a) * kick, 98, s.y + Math.sin(a) * 14 - Math.sin(a) * kick, -a, 52, 4, 4, '#1e1e1e'); continue; }
      if (s.type === 'mortar') { P.tbase.add(s.x, 0, s.y, 0, 92 * k, 18 * k, 92 * k, '#b8a070'); P.tbar.add(s.x, 16, s.y, -a, 50 * k, 30 * k, 30 * k, '#2b3418'); P.thead.add(s.x, 14, s.y, -a, 14, 40, 14, '#2b3418'); continue; }
      if (s.type === 'pill') {
        // squat concrete bunker: dark firing slit all round, a heavy gun poking out, sandbags at its foot
        const hit = s.hitT > 0; P.tbase.add(s.x, 0, s.y, 0, 104, 22, 104, hit ? '#ffffff' : '#a4a6aa'); P.tbase.add(s.x, 22, s.y, 0, 100, 9, 100, '#2a2c30');
        P.tbase.add(s.x, 31, s.y, 0, 106, 12, 106, hit ? '#ffffff' : '#b4b6ba'); P.tbase.add(s.x, 43, s.y, 0, 70, 8, 70, '#8e9094'); bagRing(s.x, s.y, 62, 14, 0, 1);
        P.tbar.add(s.x + Math.cos(a) * 30 - Math.cos(a) * kick, 26, s.y + Math.sin(a) * 30 - Math.sin(a) * kick, -a, 46, 7, 7, '#1e1e1e'); continue; }
      if (s.type === 'watch') {
        // timber tower: four legs with cross beams, a railed platform, pointed roof, searchlight and a lookout
        const hit = s.hitT > 0, wd = hit ? '#ffffff' : '#6a4626';
        for (const [ox, oz] of [[-28, -28], [28, -28], [-28, 28], [28, 28]]) P.pole.add(s.x + ox, 0, s.y + oz, 0, 9, 140, 9, wd);
        for (const y of [45, 95]) { P.tBox.add(s.x, y, s.y - 28, 0, 60, 5, 5, wd); P.tBox.add(s.x, y, s.y + 28, 0, 60, 5, 5, wd); P.tBox.add(s.x - 28, y, s.y, Math.PI / 2, 60, 5, 5, wd); P.tBox.add(s.x + 28, y, s.y, Math.PI / 2, 60, 5, 5, wd); }
        P.thead.add(s.x, 140, s.y, 0, 80, 10, 80, '#7a5230');
        for (const [ox, oz, r] of [[0, -38, 0], [0, 38, 0], [-38, 0, Math.PI / 2], [38, 0, Math.PI / 2]]) P.tBox.add(s.x + ox, 150, s.y + oz, r, 78, 16, 4, '#8a6238');
        for (const [ox, oz] of [[-36, -36], [36, -36], [-36, 36], [36, 36]]) P.pole.add(s.x + ox, 150, s.y + oz, 0, 5, 56, 5, '#5a3a1e');
        P.spike.add(s.x, 204, s.y, 0.785, 116, 34, 116, '#5a3a22');
        P.lamp.add(s.x + Math.cos(a) * 30, 176, s.y + Math.sin(a) * 30, 0, 14, 14, 14, G.g.night ? '#fff6c0' : '#d8d8c0');
        trooper(s.x, s.y, a, 0, 56, 'green', false, false, 150); continue; }
      if (s.type === 'light') { P.pole.add(s.x, 0, s.y, 0, 10, 100, 10, '#5a5f68'); P.thead.add(s.x, 96, s.y, -a, 34 * k, 26 * k, 30 * k, '#2a2d33'); P.lamp.add(s.x + Math.cos(a) * 18, 108, s.y + Math.sin(a) * 18, 0, 18, 18, 18, G.g.night ? '#fff6c0' : '#d8d8c0'); continue; }
      P.tbase.add(s.x, 0, s.y, 0, 62 * k, 46 * k, 62 * k, '#7d858f');
      P.thead.add(s.x, 46 * k, s.y, -a, 44 * k, 30 * k, 38 * k, s.hitT > 0 ? '#ffffff' : c);
      const nb = s.type === 'mg' || s.type === 'gun' ? 2 : 1;
      for (let i = 0; i < nb; i++) { const off = nb > 1 ? (i ? 7 : -7) * k : 0; P.tbar.add(s.x - Math.sin(a) * off - Math.cos(a) * kick, 62 * k, s.y + Math.cos(a) * off - Math.sin(a) * kick, -a, 46 * k, 38 * k, 38 * k, '#30343b'); }
    } else if (s.kind === 'post') { P.pole.add(s.x, 0, s.y, 0, 8, 80, 8, '#6a7078'); P.lamp.add(s.x, 84, s.y, 0, 16, 16, 16, (G.obOf(s.ob) || {}).on ? '#7fe8ff' : '#ff5a4a'); }
    else if (s.kind === 'bhq') { if (!propModel(s, 'hq', s.x, s.y - 25, 180)) { P.hut.add(s.x, 0, s.y, 0, 110, 70, 80, s.hitT > 0 ? '#ffffff' : '#4a5568'); P.cap.add(s.x, 70, s.y, 0, 116, 6, 86, '#e0b040'); } }
    else if (s.kind === 'barracks') { if (!propModel(s, 'barracks', s.x, s.y, 130)) P.hut.add(s.x, 0, s.y, 0, 120, 50, 80, '#55663f'); }
    else P.hut.add(s.x, 0, s.y, 0, 90, 26, 44, '#3a3d42');
  }
  // zombies (and nests)
  for (const z of g.zombies) {
    if (z.hp <= 0 || !inView(z.x, z.y)) continue;
    if (z.type === 'nest') { if (propModel(z, 'nest', z.x, z.y, z.w * 1.4 * (1 + 0.05 * Math.sin(g.time * 3)))) continue; const p = 1 + 0.06 * Math.sin(g.time * 3); P.nest.add(z.x, 0, z.y, 0, z.w * 1.3 * p, z.w * 0.9 * p, z.w * 1.1 * p, z.hitT > 0 ? '#ffffff' : '#7a2a9a'); continue; }
    const zm = z.giant && MODELS.zombie_king ? 'zombie_king' : 'zombie_' + z.type;
    if (g.sprites3d && !MODELS[zm]) continue;   // no model: the game draws it as a standing sprite
    const hit = z.hitT > 0;
    if (charModel(z, zm, z.x, z.y, z.ang || 0, z.w * (z.type === 'boss' ? CHAR_H.boss : CHAR_H.zombie), hit, false, z.type === 'runner')) continue;
    person(z.x, z.y, z.ang || 0, z.walk || 0, z.w * 0.9, hit ? '#ffffff' : ZCOL[z.type] || '#5b6f8a', hit ? '#ffffff' : z.type === 'boss' ? '#b04040' : '#8fbf6a', false);
  }
  // your people
  const near = (p, r) => g.zombies.some(z => z.hp > 0 && Math.abs(z.x - p.x) < r && Math.abs(z.y - p.y) < r);
  const sm = s => s.chief ? (MODELS.elite ? 'elite' : 'hero') : 'soldier';
  for (const s of g.soldiers) if (s.hp > 0 && inView(s.x, s.y) && !(MODELS[sm(s)] && charModel(s, sm(s), s.x, s.y, s.ang, s.chief ? CHAR_H.hero : CHAR_H.soldier, false, near(s, 300)))) trooper(s.x, s.y, s.ang, s.walk, s.chief ? 80 : 68, roleLook(s), firing(s), moved(s));
  for (const s of []) if (!charModel(s, sm(s), s.x, s.y, s.ang, s.chief ? CHAR_H.hero : CHAR_H.soldier, false, near(s, 300))) person(s.x, s.y, s.ang, s.walk, s.chief ? 48 : 42, s.chief ? '#dfe3ea' : s.home && s.home.ob ? '#a08058' : '#4c6b3a', s.chief ? '#2a2a30' : '#e0b48a', true);
  const L = g.lt; if (L && L.hp > 0 && inView(L.x, L.y) && !(MODELS.lt && charModel(L, 'lt', L.x, L.y, L.ang, CHAR_H.hero, false, near(L, 280)))) trooper(L.x, L.y, L.ang, L.walk, 76, 'lt', firing(L), moved(L));
  for (const t of g.trenches || []) { if (!inView(t.x, t.y, 200)) continue;
    // a sandbag parapet on both lips; the men stand down in it, heads and rifles over the top
    const nx = -Math.sin(t.a), nz = Math.cos(t.a); for (const sd of [-1, 1]) bags(t.x + nx * 26 * sd, t.y + nz * 26 * sd, t.a, 210, 9, 0, sd < 0 ? 2 : 1);
    for (const m of t.men) if (m.hp > 0) trooper(m.x, m.y, m.ang, 0, 62, 'teal', firing(m), false, -16); }
  for (const w of g.wires || []) { if (!inView(w.x, w.y, 200)) continue;
    // posts and three strands of barbed wire; it sags as it gets torn
    const ca = Math.cos(w.a), sa = Math.sin(w.a), f = Math.max(0.25, w.hp / w.max), L = 180;
    for (let i = 0; i <= 6; i++) { const u = -L / 2 + i * L / 6; P.pole.add(w.x + ca * u, 0, w.y + sa * u, 0, 6, 44 * (i % 2 ? f : 1), 6, '#5a3a1e'); if (i % 2 === 0) P.tBox.add(w.x + ca * u, 0, w.y + sa * u, -w.a + 0.7, 4, 40, 4, '#5a3a1e', 0.5); }
    for (const [hh, off] of [[12, 0], [24, 3], [36, -3]]) { P.tBox.add(w.x - sa * off, hh * f, w.y + ca * off, -w.a, L, 2, 2, '#c8ccd2');
      for (let i = 0; i < 18; i++) { const u = -L / 2 + (i + 0.5) * L / 18; P.tSph.add(w.x + ca * u - sa * off, hh * f + (i % 2 ? 2 : -2), w.y + sa * u + ca * off, 0, 5, 5, 5, '#8a9098'); } } }
  for (const c of [g.car, ...(g.bcars || [])]) if (c && c.crew) for (const q of c.crew) if (q.out && inView(q.x, q.y)) trooper(q.x, q.y, q.ang, q.walk, q.hero ? 80 : 66, q.hero ? 'commander' : 'grey', firing(q), moved(q));
  const h0 = g.hero; if (!h0.dead && !(MODELS.hero && charModel(h0, 'hero', h0.x, h0.y, h0.ang, CHAR_H.hero, h0.hitT > 0, near(h0, 280)))) trooper(h0.x, h0.y, h0.ang, h0.walk, 82, h0.hitT > 0 && Math.sin(gNow * 40) > 0 ? 'elite' : 'commander', firing(h0), moved(h0));
  const h = g.hero; if (false && !charModel(h, 'hero', h.x, h.y, h.ang, CHAR_H.hero, h.hitT > 0, near(h, 280))) person(h.x, h.y, h.ang, h.walk, 48, h.hitT > 0 ? '#ffffff' : '#3a3c44', '#c8202c', true);
  // coins
  const cm = dyn('coin', 1500);
  for (const c of g.coins_) if (inView(c.x, c.y)) if (cm) cm.add(c.x, c.y, 16, g.time * 4 + c.x); else P.coin.add(c.x, 6 + (c.z || 0), c.y, g.time * 4 + c.x, 16, 16, 16, null, 1.2);
  let li = 0;
  const flash = (x, z, y, power, color) => { if (li >= flashes.length) return; const l = flashes[li++]; l.position.set(x, y, z); l.intensity = power; l.color.set(color); };
  for (const f of g.fx) if (f.k === 'boom' && f.t < 0.35 && inView(f.x, f.y)) flash(f.x, f.y, 70, 3.2 * (1 - f.t / 0.35), 0xffa040);
  for (const f of g.fx) if (f.k === 'mflash' && f.t < 0.05 && inView(f.x, f.y)) flash(f.x, f.y + 20, 50, 1.2, 0xffd080);
  for (; li < flashes.length; li++) flashes[li].intensity = 0;
  for (const k in P) P[k].end();
  endDyn();
  sweep();
  renderer.render(scene, cam);
};

init();
if (R3D.ok) window.dispatchEvent(new Event("resize"));
})();
