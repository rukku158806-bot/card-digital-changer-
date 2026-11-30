/* Last Gate Defender — offline zombie base defense for phones.
   Open map, zombies from every side, expandable palisade base.
   Art: Kenney.nl (CC0). Sound: synthesized with WebAudio (no files). */
(() => {
'use strict';

// ---------- constants ----------
const W = 540;            // screen width in game units (height adapts to the phone)
const BAR_H = 96;         // bottom action bar
const HUD_H = 64;
const ZOOM = 0.86;        // world units -> screen units
const CELL = 80;          // base grid cell
const COLS = 17, ROWS = 23;
const WW = COLS * CELL, WH = ROWS * CELL;
const HQX = 8, HQY = 11;  // HQ cell
const MAX_SOLDIERS = 6;
const FORMATION = [[-46, 30], [46, 30], [-40, -34], [40, -34], [0, 52], [0, -56]];
const TAP_MOVE = 14, TAP_MS = 320;

// ---------- canvas / scaling ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let H = 960, scale = 1, dpr = 1;

function layout() {
  const cw = window.innerWidth, ch = window.innerHeight;
  H = Math.round(Math.min(1200, Math.max(820, W * ch / cw)));
  scale = Math.min(cw / W, ch / H);
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.style.width = Math.round(W * scale) + 'px';
  canvas.style.height = Math.round(H * scale) + 'px';
  canvas.width = Math.round(W * scale * dpr);
  canvas.height = Math.round(H * scale * dpr);
  const r = canvas.getBoundingClientRect();
  const pb = document.getElementById('pauseBtn');
  pb.style.left = (r.left + 8) + 'px';
  pb.style.top = (r.top + HUD_H + 8) + 'px';
}
window.addEventListener('resize', layout);
const viewH = () => H - HUD_H - BAR_H;

// ---------- assets ----------
const IMG = {};
const NAMES = ['hero_gun', 'hero_machine', 'soldier1', 'soldier2', 'soldier3', 'soldier4', 'zombie1', 'zombie2', 'robot',
  'grass', 'dirt', 'stone', 'sand', 'block', 'block2', 'bush', 'bushs', 'rock1', 'rock2', 'rock3',
  'tbase', 'tgun', 'tdouble', 'tcannon', 'rocket', 'rocket2', 'splat', 'splat2', 'spark', 'fire'];
function loadAll() {
  return Promise.all(NAMES.map(n => new Promise(res => {
    const im = new Image();
    im.onload = () => { IMG[n] = im; res(); };
    im.onerror = () => { IMG[n] = null; res(); };
    im.src = 'assets/' + n + '.png';
  })));
}
function tinted(img, color, alpha) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'source-atop';
  x.globalAlpha = alpha; x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}
const SPR = {};
function buildSprites() {
  SPR.walker = IMG.zombie1;
  SPR.runner = tinted(IMG.zombie2, '#ff2a2a', 0.38);
  SPR.brute = tinted(IMG.zombie1, '#1f5a1a', 0.45);
  SPR.spitter = tinted(IMG.zombie2, '#a040ff', 0.35);
  SPR.boss = tinted(IMG.robot, '#7a0000', 0.35);
  for (const k of ['walker', 'runner', 'brute', 'spitter', 'boss']) SPR[k + '_hit'] = tinted(SPR[k], '#ffffff', 0.75);
  SPR.blood = tinted(IMG.splat, '#5a0a0a', 0.9);
  SPR.blood2 = tinted(IMG.splat2, '#4a0d0d', 0.9);
  SPR.green = tinted(IMG.splat, '#2e5a12', 0.9);
}

// ---------- save ----------
const SAVE_KEY = 'lastgate_save_v1';
let save = { unlocked: 1, stars: {}, sound: true, best: 0 };
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s) save = Object.assign(save, s); } catch (e) {}
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }

// ---------- audio (synth) ----------
let actx = null, noiseBuf = null;
const lastSnd = {};
function audioInit() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.5, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { actx = null; }
}
function sfx(name) {
  if (!actx || !save.sound) return;
  const now = actx.currentTime;
  const gap = { shot: 0.045, die: 0.05, coin: 0.06, wall: 0.25, boom: 0.08, build: 0.05 }[name] || 0;
  if (lastSnd[name] && now - lastSnd[name] < gap) return;
  lastSnd[name] = now;
  const g = actx.createGain(); g.connect(actx.destination);
  const noise = (dur, freq, vol, type = 'bandpass') => {
    const s = actx.createBufferSource(); s.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    s.connect(f); f.connect(g);
    g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    s.start(now); s.stop(now + dur);
  };
  const tone = (f0, f1, dur, vol, type = 'square') => {
    const o = actx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + dur);
    o.connect(g); g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.start(now); o.stop(now + dur);
  };
  switch (name) {
    case 'shot': noise(0.06, 2200, 0.09); break;
    case 'die': tone(180, 60, 0.15, 0.08, 'sawtooth'); break;
    case 'coin': tone(900, 1500, 0.09, 0.05, 'triangle'); break;
    case 'wall': noise(0.2, 300, 0.25, 'lowpass'); break;
    case 'boom': noise(0.5, 500, 0.5, 'lowpass'); break;
    case 'buy': tone(500, 1000, 0.15, 0.08, 'triangle'); break;
    case 'build': noise(0.15, 700, 0.2, 'lowpass'); tone(300, 600, 0.12, 0.05, 'triangle'); break;
    case 'deny': tone(200, 140, 0.12, 0.06, 'square'); break;
    case 'wave': tone(220, 330, 0.5, 0.08, 'sawtooth'); break;
    case 'win': tone(523, 1046, 0.6, 0.1, 'triangle'); break;
    case 'lose': tone(300, 70, 0.9, 0.12, 'sawtooth'); break;
    case 'base': tone(120, 50, 0.3, 0.15, 'square'); break;
  }
}
function buzz(ms) { try { if (save.sound && navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

// ---------- helpers ----------
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const ck = (cx, cy) => cx + ',' + cy;
const cellOf = v => Math.floor(v / CELL);
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// ---------- game state ----------
let g = null;
let state = 'menu'; // menu | play | paused | win | lose

function levelConfig(L) {
  return {
    waves: Math.min(3 + Math.floor(L / 2), 7),
    hpMul: 1 + 0.32 * (L - 1),
    fenceMax: 170 + 35 * (L - 1),
  };
}

function newGame(level) {
  const cfg = levelConfig(level);
  g = {
    level, cfg, wave: 0, phase: 'break', coins: 90, kills: 0, earned: 0,
    base: { hp: 10, max: 10 },
    owned: new Set(), fences: new Map(), turrets: new Map(), loot: new Map(),
    hero: { x: (HQX + 0.5) * CELL, y: (HQY + 1.5) * CELL, ang: -Math.PI / 2, cd: 0, flash: 0, hp: 100, max: 100, hurtT: 0, dead: false, respawnT: 0 },
    soldiers: [], zombies: [], bullets: [], rockets: [], fx: [], decals: [], texts: [], coinsFx: [],
    power: 0, grenadeCd: 0, spawnQueue: [], spawnT: 0, shake: 0, banner: null, time: 0, boss: null,
    cam: { x: 0, y: 0 }, joy: null, alerts: [],
  };
  for (let x = HQX - 1; x <= HQX + 1; x++) for (let y = HQY - 1; y <= HQY + 2; y++) g.owned.add(ck(x, y));
  rebuildFences();
  // loot crates scattered around the starting base
  const R = rng(level * 7919 + 13);
  let tries = 0;
  while (g.loot.size < 9 && tries++ < 400) {
    const x = HQX + Math.round((R() - 0.5) * 10), y = HQY + Math.round((R() - 0.5) * 12);
    const d = Math.max(Math.abs(x - HQX), Math.abs(y - HQY - 0.5));
    if (d < 2.5 || !inBuildArea(x, y) || g.owned.has(ck(x, y))) continue;
    g.loot.set(ck(x, y), Math.round((25 + R() * 35) * (1 + 0.2 * (level - 1))));
  }
  g.cam.x = g.hero.x; g.cam.y = g.hero.y;
  g.banner = { text: 'LEVEL ' + level, sub: 'Walk anywhere · tap + tiles to expand', t: 2.4 };
}
const inBuildArea = (x, y) => x >= 1 && y >= 1 && x < COLS - 1 && y < ROWS - 1;

// fences: an edge exists between an owned cell and a non-owned neighbour.
// key = "cx,cy,s" with s in N/W (S and E edges are stored on the neighbour).
function edgeKey(cx, cy, d) {
  if (d === 0) return cx + ',' + cy + ',N';
  if (d === 3) return cx + ',' + cy + ',W';
  if (d === 2) return cx + ',' + (cy + 1) + ',N';
  return (cx + 1) + ',' + cy + ',W';
}
function rebuildFences() {
  const old = g.fences, next = new Map();
  for (const k of g.owned) {
    const [cx, cy] = k.split(',').map(Number);
    DIRS.forEach(([dx, dy], d) => {
      if (g.owned.has(ck(cx + dx, cy + dy))) return;
      const key = edgeKey(cx, cy, d);
      const prev = old.get(key);
      const horiz = d === 0 || d === 2;
      const ex = d === 1 ? cx + 1 : cx, ey = d === 2 ? cy + 1 : cy;
      const f = prev || { hp: g.cfg.fenceMax, max: g.cfg.fenceMax, hitT: 0 };
      f.horiz = horiz;
      f.x1 = ex * CELL; f.y1 = ey * CELL;
      f.x2 = f.x1 + (horiz ? CELL : 0); f.y2 = f.y1 + (horiz ? 0 : CELL);
      f.mx = (f.x1 + f.x2) / 2; f.my = (f.y1 + f.y2) / 2;
      f.out = [dx, dy];
      next.set(key, f);
    });
  }
  g.fences = next;
}
function isFrontier(cx, cy) {
  if (g.owned.has(ck(cx, cy)) || !inBuildArea(cx, cy)) return false;
  return DIRS.some(([dx, dy]) => g.owned.has(ck(cx + dx, cy + dy)));
}
function baseRadius() {
  let r = 0;
  const hx = (HQX + 0.5) * CELL, hy = (HQY + 0.5) * CELL;
  for (const k of g.owned) {
    const [cx, cy] = k.split(',').map(Number);
    r = Math.max(r, Math.hypot((cx + 0.5) * CELL - hx, (cy + 0.5) * CELL - hy));
  }
  return r + CELL;
}

function heroStats() { const p = g.power; return { dmg: Math.pow(1.28, p), rate: 4 * Math.pow(1.1, p), range: 340 }; }
function soldierStats() { const p = g.power; return { dmg: 0.9 * Math.pow(1.28, p), rate: 2.6 * Math.pow(1.1, p), range: 310 }; }
function turretStats(lvl) {
  const p = Math.pow(1.15, g.power);
  return [null, { dmg: p, rate: 4.5, range: 320, rocket: 0 }, { dmg: p, rate: 8, range: 340, rocket: 0 },
    { dmg: 1.2 * p, rate: 9, range: 370, rocket: 1.1 }][lvl];
}

// ---------- costs / actions ----------
const recruitCost = () => [40, 70, 110, 160, 220, 300][g.soldiers.length] || Infinity;
const powerCost = () => Math.round(50 * Math.pow(1.55, g.power));
const expandCost = () => 15 + 4 * (g.owned.size - 12) + 2 * g.level;
const turretCost = () => 60 + 40 * g.turrets.size;
const upgradeCost = t => 110 * t.lvl;
function fenceMissing() { let m = 0; for (const f of g.fences.values()) m += f.max - Math.max(0, f.hp); return m; }
const repairCost = () => 10 + Math.ceil(fenceMissing() / 14);

function spend(cost) {
  if (!(g.coins >= cost)) { sfx('deny'); return false; }
  g.coins -= cost; return true;
}
function tryBuy(kind) {
  if (kind === 'recruit') {
    if (g.soldiers.length >= MAX_SOLDIERS || !spend(recruitCost())) return sfx('deny');
    const i = g.soldiers.length;
    g.soldiers.push({ x: g.hero.x, y: g.hero.y, ang: -Math.PI / 2, cd: rand(0, 0.4), flash: 0, idx: i, spr: 'soldier' + (1 + (i % 4)) });
    floatText(g.hero.x, g.hero.y - 40, 'Soldier joined!', '#4cd964'); sfx('buy');
  } else if (kind === 'power') {
    if (g.power >= 12 || !spend(powerCost())) return sfx('deny');
    g.power++; floatText(g.hero.x, g.hero.y - 40, 'POWER ' + (g.power + 1), '#ffcc33'); sfx('buy');
  } else if (kind === 'repair') {
    if (fenceMissing() < 1 || !spend(repairCost())) return sfx('deny');
    for (const f of g.fences.values()) f.hp = f.max;
    floatText(g.hero.x, g.hero.y - 40, 'Fence repaired', '#4cd964'); sfx('build');
  } else if (kind === 'grenade') {
    if (g.grenadeCd > 0) return sfx('deny');
    throwGrenade();
  }
}
function handleTap(wx, wy) {
  const cx = cellOf(wx), cy = cellOf(wy), key = ck(cx, cy);
  if (g.owned.has(key)) {
    if (cx === HQX && cy === HQY) return;
    const t = g.turrets.get(key);
    if (t) {
      if (t.lvl >= 3) { floatText(wx, wy - 20, 'Max level', '#9aa6b2'); return sfx('deny'); }
      if (!spend(upgradeCost(t))) return floatText(wx, wy - 20, 'Need ' + upgradeCost(t), '#ff6b6b');
      t.lvl++; floatText(wx, wy - 20, 'Turret Lv' + t.lvl, '#3fd0ff'); sfx('build');
    } else {
      const c = turretCost();
      if (!spend(c)) return floatText(wx, wy - 20, 'Turret costs ' + c, '#ff6b6b');
      g.turrets.set(key, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, lvl: 1, ang: -Math.PI / 2, cd: 0, rcd: 0, flash: 0 });
      floatText(wx, wy - 20, 'Turret built', '#3fd0ff'); sfx('build');
    }
    return;
  }
  if (isFrontier(cx, cy)) {
    if (g.zombies.some(z => cellOf(z.x) === cx && cellOf(z.y) === cy)) { floatText(wx, wy, 'Zombies in the way!', '#ff6b6b'); return sfx('deny'); }
    const c = expandCost();
    if (!spend(c)) return floatText(wx, wy, 'Need ' + c + ' coins', '#ff6b6b');
    g.owned.add(key); rebuildFences(); sfx('build');
    const loot = g.loot.get(key);
    if (loot) {
      g.loot.delete(key); g.coins += loot; g.earned += loot;
      floatText(wx, wy - 10, '+' + loot + ' loot!', '#ffcc33');
      for (let i = 0; i < 6; i++) spawnCoinFx((cx + 0.5) * CELL + rand(-20, 20), (cy + 0.5) * CELL + rand(-20, 20), i * 0.05);
    }
  }
}

function throwGrenade() {
  let best = null, bestN = -1;
  for (const z of g.zombies) {
    if (Math.hypot(z.x - g.hero.x, z.y - g.hero.y) > 420) continue;
    let n = 0;
    for (const o of g.zombies) if (Math.abs(o.x - z.x) < 80 && Math.abs(o.y - z.y) < 80) n++;
    if (n > bestN) { bestN = n; best = z; }
  }
  if (!best) { floatText(g.hero.x, g.hero.y - 40, 'No zombies in range', '#9aa6b2'); return sfx('deny'); }
  g.grenadeCd = 14;
  g.rockets.push({ x: g.hero.x, y: g.hero.y, tx: best.x, ty: best.y, sx: g.hero.x, sy: g.hero.y, t: 0, dur: 0.55, grenade: true, dmg: 14 * Math.pow(1.25, g.power) * g.cfg.hpMul, r: 105 });
}

// ---------- waves ----------
const DIR_NAMES = ['East', 'South-East', 'South', 'South-West', 'West', 'North-West', 'North', 'North-East'];
function startWave() {
  g.wave++;
  g.phase = 'wave';
  const L = g.level, w = g.wave, last = w === g.cfg.waves;
  const q = [];
  const count = Math.round(20 + 7 * L + 8 * w);
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    let type = 'walker';
    if ((L >= 2 || w >= 2) && r < 0.18 + 0.02 * L) type = 'runner';
    else if ((L >= 3 || w >= 3) && r < 0.27 + 0.02 * L) type = 'brute';
    else if (L >= 4 && r < 0.35 + 0.015 * L) type = 'spitter';
    q.push(type);
  }
  if (last) {
    if (L === 1) q.splice(Math.floor(q.length * 0.6), 0, 'brute', 'brute');
    else q.splice(Math.floor(q.length * 0.5), 0, 'boss');
  }
  // the horde comes from 1–3 directions
  const nDirs = Math.min(3, 1 + Math.floor((L + w) / 3));
  const first = Math.floor(Math.random() * 8);
  g.dirs = [];
  for (let i = 0; i < nDirs; i++) g.dirs.push((first + i * (3 + Math.floor(Math.random() * 2))) % 8);
  g.spawnQueue = q;
  g.spawnGap = Math.max(0.12, 0.75 - 0.04 * L - 0.05 * w);
  g.spawnT = 0.5;
  const from = g.dirs.map(d => DIR_NAMES[d]).join(' & ');
  g.banner = { text: last ? 'FINAL WAVE' : 'WAVE ' + w, sub: (last && L > 1 ? 'Boss incoming! ' : '') + 'From the ' + from, t: 2.6 };
  sfx('wave');
}

const ZT = {
  walker: { hp: 3, sp: [30, 42], dps: 4, coin: 3, r: 16, sc: 1.2, dmgBase: 1 },
  runner: { hp: 2, sp: [68, 88], dps: 4, coin: 4, r: 15, sc: 1.15, dmgBase: 1 },
  brute: { hp: 16, sp: [22, 28], dps: 14, coin: 12, r: 25, sc: 1.8, dmgBase: 3 },
  spitter: { hp: 5, sp: [34, 42], dps: 7, coin: 7, r: 16, sc: 1.3, dmgBase: 1 },
  boss: { hp: 240, sp: [17, 19], dps: 60, coin: 90, r: 38, sc: 2.3, dmgBase: 10 },
};
function spawnZombie(type, dirIdx) {
  const t = ZT[type];
  const hp = t.hp * g.cfg.hpMul * (1 + 0.07 * (g.wave - 1));
  const a = dirIdx * Math.PI / 4 + rand(-0.45, 0.45);
  const R = Math.max(620, baseRadius() + 460) + rand(0, 120);
  const hx = (HQX + 0.5) * CELL, hy = (HQY + 0.5) * CELL;
  const z = {
    type, x: clamp(hx + Math.cos(a) * R, 20, WW - 20), y: clamp(hy + Math.sin(a) * R, 20, WH - 20),
    hp, max: hp, sp: rand(t.sp[0], t.sp[1]), r: t.r, sc: t.sc, dps: t.dps * (1 + 0.12 * (g.level - 1)),
    coin: t.coin, hitT: 0, wob: rand(0, 6.28), ang: 0, atk: null, dmgBase: t.dmgBase,
    ox: rand(-30, 30), oy: rand(-30, 30),
  };
  g.zombies.push(z);
  if (type === 'boss') g.boss = z;
}

// ---------- movement / collision ----------
// Returns the intact fence crossed when moving from p0 to p1 along one axis, or null.
function fenceBetween(axis, x0, y0, x1, y1) {
  if (axis === 'x') {
    const c0 = cellOf(x0), c1 = cellOf(x1), cy = cellOf(y0);
    if (c0 === c1) return null;
    const key = Math.max(c0, c1) + ',' + cy + ',W';
    const f = g.fences.get(key);
    return f && f.hp > 0 ? f : null;
  }
  const c0 = cellOf(y0), c1 = cellOf(y1), cx = cellOf(x0);
  if (c0 === c1) return null;
  const f = g.fences.get(cx + ',' + Math.max(c0, c1) + ',N');
  return f && f.hp > 0 ? f : null;
}
function moveZombie(z, dx, dy) {
  z.atk = null;
  const lx = Math.sign(dx) * z.r * 0.55, ly = Math.sign(dy) * z.r * 0.55;
  if (dx) {
    const f = fenceBetween('x', z.x + lx, z.y, z.x + dx + lx, z.y);
    if (f) z.atk = f; else z.x += dx;
  }
  if (dy) {
    const f = fenceBetween('y', z.x, z.y + ly, z.x, z.y + dy + ly);
    if (f) z.atk = z.atk || f; else z.y += dy;
  }
}
// people stay on owned ground
const inBase = (x, y) => g.owned.has(ck(cellOf(x), cellOf(y)));
function heroDown() {
  const h = g.hero;
  h.dead = true; h.respawnT = 5; h.hp = 0;
  g.shake = 14; buzz([100, 60, 200]); sfx('base');
  explode(h.x, h.y, 0, 0, true);
  g.banner = { text: "YOU'RE DOWN!", sub: 'Back at the HQ in 5 seconds', t: 2.5 };
}
function canStand(x, y, r) {
  return g.owned.has(ck(cellOf(x - r), cellOf(y - r))) && g.owned.has(ck(cellOf(x + r), cellOf(y - r))) &&
    g.owned.has(ck(cellOf(x - r), cellOf(y + r))) && g.owned.has(ck(cellOf(x + r), cellOf(y + r)));
}
function movePerson(p, dx, dy, r = 12) {
  if (canStand(p.x + dx, p.y, r)) p.x += dx;
  if (canStand(p.x, p.y + dy, r)) p.y += dy;
}

// ---------- combat ----------
function pickTarget(x, y, range) {
  let best = null, bestScore = -Infinity;
  const r2 = range * range;
  for (const z of g.zombies) {
    if (z.hp <= 0) continue;
    const d2 = (z.x - x) ** 2 + (z.y - y) ** 2;
    if (d2 > r2) continue;
    const inside = g.owned.has(ck(cellOf(z.x), cellOf(z.y)));
    const score = -Math.sqrt(d2) + (inside ? 260 : 0) + (z.atk ? 80 : 0) + (z.type === 'boss' ? 40 : 0);
    if (score > bestScore) { bestScore = score; best = z; }
  }
  return best;
}
function fire(src, target, dmg, color, spread = 0.05, muzzle = 26) {
  const ang = Math.atan2(target.y - src.y, target.x - src.x) + rand(-spread, spread);
  src.ang = ang;
  const mx = src.x + Math.cos(ang) * muzzle, my = src.y + Math.sin(ang) * muzzle;
  g.bullets.push({ x: mx, y: my, px: mx, py: my, vx: Math.cos(ang) * 900, vy: Math.sin(ang) * 900, dmg, life: 0.55, color });
  src.flash = 0.05;
  sfx('shot');
}
function hurt(z, dmg) {
  if (z.hp <= 0) return;
  z.hp -= dmg; z.hitT = 0.07;
  if (z.hp <= 0) kill(z);
}
function spawnCoinFx(wx, wy, delay = 0) { g.coinsFx.push({ wx, wy, t: -delay }); }
function kill(z) {
  g.kills++;
  const c = Math.round(z.coin * (1 + 0.1 * (g.level - 1)));
  g.coins += c; g.earned += c;
  g.decals.push({ x: z.x, y: z.y, a: rand(0, 6.28), s: z.sc * rand(0.6, 0.9), img: z.type === 'brute' || z.type === 'spitter' ? 'green' : (Math.random() < 0.5 ? 'blood' : 'blood2'), life: 12 });
  if (g.decals.length > 90) g.decals.shift();
  for (let i = 0; i < 6; i++) g.fx.push({ k: 'p', x: z.x, y: z.y, vx: rand(-120, 120), vy: rand(-120, 120), life: rand(0.2, 0.45), c: '#8b1010', s: rand(2, 4) });
  spawnCoinFx(z.x, z.y);
  if (z === g.boss) { g.boss = null; g.shake = 14; explode(z.x, z.y, 0, 0, true); }
  sfx('die');
}
function explode(x, y, dmg, r, visualOnly) {
  g.fx.push({ k: 'boom', x, y, t: 0, r: r || 90 });
  for (let i = 0; i < 14; i++) g.fx.push({ k: 'p', x, y, vx: rand(-260, 260), vy: rand(-260, 260), life: rand(0.25, 0.6), c: Math.random() < 0.5 ? '#ffb030' : '#ff5a1a', s: rand(2, 5) });
  g.shake = Math.max(g.shake, visualOnly ? 10 : 6);
  sfx('boom');
  if (visualOnly) return;
  for (const z of g.zombies) {
    const d2 = (z.x - x) ** 2 + (z.y - y) ** 2;
    if (d2 < (r + z.r) ** 2) hurt(z, dmg * (1 - 0.5 * Math.sqrt(d2) / (r + z.r)));
  }
}
function floatText(x, y, text, color) { g.texts.push({ x, y, text, color, t: 0 }); }

// ---------- update ----------
function update(dt) {
  g.time += dt;
  if (g.banner) { g.banner.t -= dt; if (g.banner.t <= 0) g.banner = null; }
  g.shake = Math.max(0, g.shake - dt * 30);
  g.grenadeCd = Math.max(0, g.grenadeCd - dt);

  if (g.phase === 'wave') {
    if (g.spawnQueue.length) {
      g.spawnT -= dt;
      if (g.spawnT <= 0) {
        const burst = Math.random() < 0.25 ? Math.min(3 + Math.floor(Math.random() * 6), g.spawnQueue.length) : 1;
        const dir = g.dirs[Math.floor(Math.random() * g.dirs.length)];
        for (let i = 0; i < burst; i++) spawnZombie(g.spawnQueue.shift(), dir);
        g.spawnT = g.spawnGap * rand(0.6, 1.4) * (burst > 1 ? 2 : 1);
      }
    } else if (!g.zombies.length) {
      const bonus = 20 + 6 * g.wave + 3 * g.level;
      g.coins += bonus; g.earned += bonus;
      if (g.wave >= g.cfg.waves) return levelWon();
      g.phase = 'break';
      g.banner = { text: 'WAVE CLEARED', sub: '+' + bonus + ' coins · get ready, then start', t: 2.4 };
    }
  }

  // hero (virtual joystick)
  const h = g.hero;
  if (h.dead) {
    h.respawnT -= dt;
    if (h.respawnT <= 0) { h.dead = false; h.hp = h.max; h.x = (HQX + 0.5) * CELL; h.y = (HQY + 1.5) * CELL; floatText(h.x, h.y - 40, 'Back in action!', '#4cd964'); }
  } else {
    h.hurtT -= dt;
    if (h.hurtT < -2.5) h.hp = Math.min(h.max, h.hp + (inBase(h.x, h.y) ? 14 : 4) * dt);
    // grab crates by walking onto them
    const lk = ck(cellOf(h.x), cellOf(h.y)), loot = g.loot.get(lk);
    if (loot && Math.hypot(h.x - (cellOf(h.x) + 0.5) * CELL, h.y - (cellOf(h.y) + 0.5) * CELL) < 34) {
      g.loot.delete(lk); g.coins += loot; g.earned += loot;
      floatText(h.x, h.y - 30, '+' + loot + ' loot!', '#ffcc33');
      for (let i = 0; i < 6; i++) spawnCoinFx(h.x + rand(-20, 20), h.y + rand(-20, 20), i * 0.05);
    }
  }
  if (g.joy && !h.dead) {
    let jx = g.joy.x - g.joy.ox, jy = g.joy.y - g.joy.oy;
    const m = Math.hypot(jx, jy);
    if (m > 6) {
      const k = Math.min(1, m / 50) * 230 * dt / m;
      h.x = clamp(h.x + jx * k, 16, WW - 16); h.y = clamp(h.y + jy * k, 16, WH - 16);
    }
  }

  const hs = heroStats();
  h.cd -= dt; h.flash -= dt;
  const ht = h.dead ? null : pickTarget(h.x, h.y, hs.range);
  if (ht) { if (h.cd <= 0) { fire(h, ht, hs.dmg, '#7fe8ff', 0.04, 28); h.cd = 1 / hs.rate; } }
  else if (g.joy) { const jx = g.joy.x - g.joy.ox, jy = g.joy.y - g.joy.oy; if (Math.hypot(jx, jy) > 6) h.ang = Math.atan2(jy, jx); }

  const ss = soldierStats();
  for (const s of g.soldiers) {
    const off = FORMATION[s.idx];
    const tx = h.x + off[0], ty = h.y + off[1];
    const dx = (tx - s.x) * Math.min(1, dt * 5), dy = (ty - s.y) * Math.min(1, dt * 5);
    s.x += dx; s.y += dy;
    s.cd -= dt; s.flash -= dt;
    const t = pickTarget(s.x, s.y, ss.range);
    if (t && s.cd <= 0) { fire(s, t, ss.dmg, '#ffe27a', 0.07, 26); s.cd = 1 / ss.rate * rand(0.9, 1.1); }
  }

  for (const t of g.turrets.values()) {
    const st = turretStats(t.lvl);
    t.cd -= dt; t.rcd -= dt; t.flash -= dt;
    const tg = pickTarget(t.x, t.y, st.range);
    if (!tg) continue;
    if (t.cd <= 0) { fire(t, tg, st.dmg, '#9dffb0', 0.06, 24); t.cd = 1 / st.rate; }
    if (st.rocket && t.rcd <= 0) {
      g.rockets.push({ x: t.x, y: t.y, sx: t.x, sy: t.y, tx: tg.x, ty: tg.y, t: 0, dur: 0.6, dmg: 5 * Math.pow(1.2, g.power), r: 60 });
      t.rcd = 1 / st.rocket;
    }
  }

  // bullets
  for (const b of g.bullets) {
    b.px = b.x; b.py = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    for (const z of g.zombies) {
      if (z.hp <= 0) continue;
      const r = z.r;
      const ex = b.x - b.px, ey = b.y - b.py, fx = b.px - z.x, fy = b.py - z.y;
      if (Math.abs(fx) > 60 + Math.abs(ex) || Math.abs(fy) > 60 + Math.abs(ey)) continue;
      const a = ex * ex + ey * ey, bb = 2 * (fx * ex + fy * ey), c = fx * fx + fy * fy - r * r;
      let disc = bb * bb - 4 * a * c;
      if (disc < 0) continue;
      disc = Math.sqrt(disc);
      const t1 = (-bb - disc) / (2 * a), t2 = (-bb + disc) / (2 * a);
      if ((t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1) || (t1 < 0 && t2 > 1)) {
        hurt(z, b.dmg);
        g.fx.push({ k: 'p', x: b.x, y: b.y, vx: rand(-60, 60), vy: rand(-60, 60), life: 0.18, c: '#b01818', s: 2.5 });
        b.life = 0; break;
      }
    }
  }
  g.bullets = g.bullets.filter(b => b.life > 0);

  for (const r of g.rockets) {
    r.t += dt;
    const k = Math.min(1, r.t / r.dur);
    r.x = r.sx + (r.tx - r.sx) * k; r.y = r.sy + (r.ty - r.sy) * k;
    r.ang = Math.atan2(r.ty - r.sy, r.tx - r.sx);
    if (k >= 1) { r.done = true; explode(r.tx, r.ty, r.dmg, r.r); if (r.grenade) buzz(40); }
  }
  g.rockets = g.rockets.filter(r => !r.done);

  // zombies: head for the HQ, chew through any fence in the way
  const hqx = (HQX + 0.5) * CELL, hqy = (HQY + 0.5) * CELL;
  for (const z of g.zombies) {
    z.hitT -= dt;
    if (z.hp <= 0) continue;
    z.wob += dt * 3;
    // chase the hero when he's close and reachable (outside, or both inside)
    const hd = Math.hypot(h.x - z.x, h.y - z.y);
    const chase = !h.dead && hd < 280 && (!inBase(h.x, h.y) || inBase(z.x, z.y));
    if (chase && hd < z.r + 16) {
      h.hp -= z.dps * 1.6 * dt; h.hurtT = 0; z.ang = Math.atan2(h.y - z.y, h.x - z.x); z.atk = null;
      if (Math.random() < dt * 4) g.fx.push({ k: 'p', x: h.x, y: h.y, vx: rand(-80, 80), vy: rand(-80, 80), life: 0.3, c: '#c01818', s: 3 });
      if (h.hp <= 0 && !h.dead) heroDown();
      continue;
    }
    const tx = chase ? h.x : hqx + z.ox, ty = chase ? h.y : hqy + z.oy;
    const dx = tx - z.x, dy = ty - z.y, d = Math.hypot(dx, dy) || 1;
    const sp = z.sp * (z.hitT > 0 ? 0.55 : 1) * dt;
    const side = Math.sin(z.wob) * 0.25;
    const vx = (dx / d) - (dy / d) * side, vy = (dy / d) + (dx / d) * side;
    moveZombie(z, vx * sp, vy * sp);
    if (z.atk) {
      const f = z.atk;
      f.hp -= z.dps * dt; f.hitT = 0.4;
      z.ang = Math.atan2(f.my - z.y, f.mx - z.x);
      if (f.hp <= 0) {
        f.hp = 0; g.shake = Math.max(g.shake, 5); sfx('wall'); buzz(30);
        for (let i = 0; i < 8; i++) g.fx.push({ k: 'p', x: f.mx + rand(-30, 30), y: f.my + rand(-30, 30), vx: rand(-90, 90), vy: rand(-90, 90), life: 0.5, c: '#8a5a2b', s: 4 });
        g.alerts.push({ x: f.mx, y: f.my, t: 3 });
      }
    } else z.ang = Math.atan2(vy, vx);
    if (Math.hypot(z.x - hqx, z.y - hqy) < 34) {
      g.base.hp -= z.dmgBase; z.hp = 0;
      g.shake = 12; sfx('base'); buzz(80);
      floatText(hqx, hqy - 40, '-' + z.dmgBase + ' HQ', '#ff4d4d');
      if (z === g.boss) g.boss = null;
    }
  }
  if (g.zombies.some(z => z.atk)) { g.wallT = (g.wallT || 0) - dt; if (g.wallT <= 0) { sfx('wall'); g.wallT = 0.7; } }
  g.zombies = g.zombies.filter(z => z.hp > 0);
  for (const f of g.fences.values()) f.hitT -= dt;

  // separation (bucketed so big hordes stay cheap)
  const buckets = new Map();
  for (const z of g.zombies) {
    const k = ck(Math.floor(z.x / 48), Math.floor(z.y / 48));
    (buckets.get(k) || buckets.set(k, []).get(k)).push(z);
  }
  for (const z of g.zombies) {
    const bx = Math.floor(z.x / 48), by = Math.floor(z.y / 48);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const list = buckets.get(ck(bx + ox, by + oy)); if (!list) continue;
      for (const o of list) {
        if (o === z) continue;
        const dx = z.x - o.x, dy = z.y - o.y, rr = (z.r + o.r) * 0.75, d2 = dx * dx + dy * dy;
        if (d2 < rr * rr && d2 > 0.01) {
          const d = Math.sqrt(d2), push = (rr - d) * 0.25 / d;
          const atk = z.atk;
          moveZombie(z, dx * push, dy * push);
          z.atk = atk || z.atk;
        }
      }
    }
  }

  // fx
  for (const f of g.fx) {
    if (f.k === 'p') { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.9; f.vy *= 0.9; f.life -= dt; }
    else if (f.k === 'boom') { f.t += dt; if (f.t > 0.45) f.life = -1; }
  }
  g.fx = g.fx.filter(f => f.k === 'p' ? f.life > 0 : f.life !== -1);
  if (g.fx.length > 500) g.fx.splice(0, g.fx.length - 500);
  for (const c of g.coinsFx) { c.t += dt; if (c.t > 0.6 && !c.done) { c.done = true; sfx('coin'); } }
  g.coinsFx = g.coinsFx.filter(c => !c.done);
  for (const d of g.decals) d.life -= dt;
  g.decals = g.decals.filter(d => d.life > 0);
  for (const t of g.texts) t.t += dt;
  g.texts = g.texts.filter(t => t.t < 1.3);
  for (const a of g.alerts) a.t -= dt;
  g.alerts = g.alerts.filter(a => a.t > 0);

  // camera follows the hero
  const vw = W / ZOOM, vh = viewH() / ZOOM;
  const cx = clamp(h.x, vw / 2, WW - vw / 2), cy = clamp(h.y, vh / 2, WH - vh / 2);
  g.cam.x += (cx - g.cam.x) * Math.min(1, dt * 6);
  g.cam.y += (cy - g.cam.y) * Math.min(1, dt * 6);

  if (g.base.hp <= 0) levelLost();
}

// ---------- drawing ----------
let bgCanvas = null;
function buildBackground() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = WW; bgCanvas.height = WH;
  const b = bgCanvas.getContext('2d');
  const R = rng(4321);
  for (let y = 0; y < WH; y += 64) for (let x = 0; x < WW; x += 64) b.drawImage(IMG.dirt, x, y);
  b.fillStyle = 'rgba(60,30,20,0.18)'; b.fillRect(0, 0, WW, WH);
  for (let i = 0; i < 40; i++) {
    b.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,230,200,0.05)';
    b.beginPath(); b.ellipse(R() * WW, R() * WH, 40 + R() * 90, 20 + R() * 50, R() * 3, 0, 6.283); b.fill();
  }
  const decor = ['rock1', 'rock2', 'rock3', 'bushs', 'bush'];
  for (let i = 0; i < 60; i++) {
    const x = R() * WW, y = R() * WH;
    if (Math.abs(x - (HQX + 0.5) * CELL) < 420 && Math.abs(y - (HQY + 0.5) * CELL) < 480) continue;
    const im = IMG[decor[Math.floor(R() * decor.length)]], s = 0.5 + R() * 0.6;
    b.drawImage(im, x - 32 * s, y - 32 * s, 64 * s, 64 * s);
  }
  // world edge darkening
  const grd = b.createRadialGradient(WW / 2, WH / 2, WH * 0.3, WW / 2, WH / 2, WH * 0.75);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.45)');
  b.fillStyle = grd; b.fillRect(0, 0, WW, WH);
}

function drawRot(img, x, y, ang, s = 1, ox = 0.5, oy = 0.5) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s, s);
  ctx.drawImage(img, -img.width * ox, -img.height * oy);
  ctx.restore();
}
function shadow(x, y, r) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(x + 3, y + 5, r, r * 0.75, 0, 0, 6.283); ctx.fill();
}
function drawFlash(x, y, ang, dist, s = 0.35) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  drawRot(IMG.spark, x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, ang, s);
  ctx.restore();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function coinIcon(x, y, r) {
  ctx.fillStyle = '#b8860b'; ctx.beginPath(); ctx.arc(x, y + 1.5, r, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#ffcc33'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#fff2a8'; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.3, 0, 6.283); ctx.fill();
}
const worldToScreen = (x, y) => ({ x: (x - g.cam.x) * ZOOM + W / 2, y: (y - g.cam.y) * ZOOM + HUD_H + viewH() / 2 });
const screenToWorld = (x, y) => ({ x: (x - W / 2) / ZOOM + g.cam.x, y: (y - HUD_H - viewH() / 2) / ZOOM + g.cam.y });

function drawFence(f) {
  const n = 8, frac = f.hp / f.max;
  if (f.hp <= 0) {
    ctx.fillStyle = 'rgba(90,60,30,0.7)';
    for (let i = 0; i < n; i += 2) {
      const t = (i + 0.5) / n;
      ctx.save(); ctx.translate(f.x1 + (f.x2 - f.x1) * t + (i % 3) * 3, f.y1 + (f.y2 - f.y1) * t + (i % 4) * 3); ctx.rotate(i);
      ctx.fillRect(-7, -2.5, 14, 5); ctx.restore();
    }
    return;
  }
  const show = Math.max(1, Math.ceil(n * frac));
  const shake = f.hitT > 0 ? Math.sin(g.time * 40) * 1.2 : 0;
  for (let i = 0; i < n; i++) {
    if (frac < 1 && ((i * 5) % n) >= show) continue;
    const t = (i + 0.5) / n;
    const x = f.x1 + (f.x2 - f.x1) * t + (f.horiz ? 0 : shake), y = f.y1 + (f.y2 - f.y1) * t + (f.horiz ? shake : 0);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.arc(x + 3, y + 4, 6.5, 0, 6.283); ctx.fill();
    ctx.fillStyle = frac > 0.5 ? '#7a4a22' : '#6a3a1a'; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 6.283); ctx.fill();
    ctx.fillStyle = frac > 0.5 ? '#c99256' : '#a8743f'; ctx.beginPath(); ctx.arc(x, y - 1, 4.5, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(90,50,20,0.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y - 1, 2.2, 0, 6.283); ctx.stroke();
  }
  if (frac < 1) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(f.mx - 16, f.my - 14, 32, 4);
    ctx.fillStyle = frac > 0.5 ? '#4cd964' : frac > 0.25 ? '#ffcc33' : '#ff4d4d'; ctx.fillRect(f.mx - 16, f.my - 14, 32 * frac, 4);
  }
}

function draw() {
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  if (!bgCanvas) buildBackground();
  ctx.fillStyle = '#20140c'; ctx.fillRect(0, 0, W, H);

  // ----- world -----
  ctx.save();
  ctx.beginPath(); ctx.rect(0, HUD_H, W, viewH()); ctx.clip();
  ctx.translate(W / 2, HUD_H + viewH() / 2);
  if (g.shake > 0) ctx.translate(rand(-g.shake, g.shake) * 0.5, rand(-g.shake, g.shake) * 0.5);
  ctx.scale(ZOOM, ZOOM);
  ctx.translate(-g.cam.x, -g.cam.y);
  const vx0 = g.cam.x - W / ZOOM / 2 - CELL, vx1 = g.cam.x + W / ZOOM / 2 + CELL;
  const vy0 = g.cam.y - viewH() / ZOOM / 2 - CELL, vy1 = g.cam.y + viewH() / ZOOM / 2 + CELL;
  const vis = (x, y) => x > vx0 && x < vx1 && y > vy0 && y < vy1;

  ctx.drawImage(bgCanvas, 0, 0);

  // base floor (concrete)
  for (const k of g.owned) {
    const [cx, cy] = k.split(',').map(Number);
    const x = cx * CELL, y = cy * CELL;
    if (!vis(x + 40, y + 40)) continue;
    ctx.fillStyle = '#cfd4d8'; ctx.fillRect(x, y, CELL, CELL);
    ctx.globalAlpha = 0.25; ctx.drawImage(IMG.stone, x, y, CELL, CELL); ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.06)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);
  }

  // decals
  for (const d of g.decals) {
    if (!vis(d.x, d.y)) continue;
    ctx.globalAlpha = Math.min(1, d.life / 3) * 0.85;
    drawRot(SPR[d.img], d.x, d.y, d.a, d.s);
  }
  ctx.globalAlpha = 1;

  // loot crates & frontier (+) tiles
  const building = true, fighting = g.phase === 'wave';
  const ec = expandCost();
  for (const [k, v] of g.loot) {
    const [cx, cy] = k.split(',').map(Number);
    const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
    if (!vis(x, y)) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x - 20, y - 12, 44, 32);
    ctx.fillStyle = '#9a6a35'; ctx.fillRect(x - 22, y - 16, 44, 30);
    ctx.strokeStyle = '#5a3a18'; ctx.lineWidth = 3; ctx.strokeRect(x - 22, y - 16, 44, 30);
    ctx.beginPath(); ctx.moveTo(x - 22, y - 16); ctx.lineTo(x + 22, y + 14); ctx.stroke();
    coinIcon(x + 14, y - 18, 8);
  }
  if (building) {
    const pulse = 0.5 + 0.5 * Math.sin(g.time * 4);
    const seen = new Set();
    for (const k of g.owned) {
      const [cx, cy] = k.split(',').map(Number);
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy, nk = ck(nx, ny);
        if (seen.has(nk) || !isFrontier(nx, ny)) continue;
        seen.add(nk);
        const x = nx * CELL, y = ny * CELL;
        if (!vis(x + 40, y + 40)) continue;
        const afford = g.coins >= ec;
        if (fighting) ctx.globalAlpha = afford ? 0.6 : 0.3;
        ctx.fillStyle = afford ? 'rgba(63,208,255,' + (0.10 + 0.10 * pulse) + ')' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(x + 4, y + 4, CELL - 8, CELL - 8);
        ctx.setLineDash([8, 6]); ctx.strokeStyle = afford ? 'rgba(63,208,255,0.8)' : 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
        ctx.strokeRect(x + 6, y + 6, CELL - 12, CELL - 12); ctx.setLineDash([]);
        ctx.textAlign = 'center'; ctx.fillStyle = afford ? '#fff' : 'rgba(255,255,255,0.5)';
        ctx.font = 'bold 26px system-ui'; ctx.fillText('+', x + 40, y + 40);
        ctx.font = 'bold 14px system-ui'; ctx.fillStyle = afford ? '#ffcc33' : '#ff8a8a'; ctx.fillText(ec, x + 46, y + 62);
        coinIcon(x + 28, y + 57, 6);
        ctx.globalAlpha = 1;
      }
    }
  }

  // HQ
  {
    const x = (HQX + 0.5) * CELL, y = (HQY + 0.5) * CELL;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x - 30, y - 26, 66, 62);
    ctx.drawImage(IMG.block2, x - 34, y - 34, 68, 68);
    ctx.fillStyle = '#3fd0ff'; ctx.fillRect(x - 34, y + 30, 68 * (g.base.hp / g.base.max), 5);
    ctx.strokeStyle = '#333'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 46); ctx.stroke();
    ctx.fillStyle = '#ff4d4d'; ctx.beginPath(); ctx.moveTo(x, y - 46); ctx.lineTo(x + 22 + Math.sin(g.time * 5) * 3, y - 40); ctx.lineTo(x, y - 33); ctx.fill();
  }

  // turrets
  for (const t of g.turrets.values()) {
    if (!vis(t.x, t.y)) continue;
    ctx.drawImage(IMG.tbase, t.x - 30, t.y - 30, 60, 60);
    const gun = t.lvl === 1 ? IMG.tgun : t.lvl === 2 ? IMG.tdouble : IMG.tcannon;
    drawRot(gun, t.x, t.y, t.ang + Math.PI / 2, 0.85, 0.5, 0.62);
    if (t.flash > 0) drawFlash(t.x, t.y, t.ang, 32, 0.3);
    ctx.fillStyle = '#1d7ea0'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('★'.repeat(t.lvl), t.x, t.y + 36);
  }

  // fences
  for (const f of g.fences.values()) if (vis(f.mx, f.my)) drawFence(f);

  // zombies
  g.zombies.sort((a, b) => a.y - b.y);
  for (const z of g.zombies) {
    if (!vis(z.x, z.y)) continue;
    shadow(z.x, z.y, z.r * 0.9);
    const ang = z.ang + Math.sin(z.wob * 2) * 0.12 + (z.atk ? Math.sin(g.time * 12 + z.wob) * 0.18 : 0);
    drawRot(z.hitT > 0 ? SPR[z.type + '_hit'] : SPR[z.type], z.x, z.y, ang, z.sc);
    if (z.hp < z.max && z.type !== 'boss') {
      const w = 26 * z.sc;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(z.x - w / 2, z.y - 26 * z.sc, w, 4);
      ctx.fillStyle = '#ff4d4d'; ctx.fillRect(z.x - w / 2, z.y - 26 * z.sc, w * Math.max(0, z.hp / z.max), 4);
    }
  }

  // squad
  const hs = g.hero;
  for (const s of g.soldiers) {
    shadow(s.x, s.y, 14);
    drawRot(IMG[s.spr], s.x, s.y, s.ang, 0.95, 0.35, 0.5);
    if (s.flash > 0) drawFlash(s.x, s.y, s.ang, 30, 0.28);
  }
  if (hs.dead) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.arc((HQX + 0.5) * CELL, (HQY + 1.5) * CELL, 26, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(Math.ceil(hs.respawnT), (HQX + 0.5) * CELL, (HQY + 1.5) * CELL + 7);
  } else {
  ctx.strokeStyle = hs.hurtT > -0.15 ? 'rgba(255,60,60,0.95)' : 'rgba(76,217,100,0.9)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(hs.x, hs.y, 24, g.time * 3, g.time * 3 + 4.4); ctx.stroke();
  ctx.strokeStyle = 'rgba(127,232,255,0.12)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(hs.x, hs.y, heroStats().range, 0, 6.283); ctx.stroke();
  shadow(hs.x, hs.y, 16);
  drawRot(g.power >= 3 ? IMG.hero_machine : IMG.hero_gun, hs.x, hs.y, hs.ang, 1.1, 0.35, 0.5);
  if (hs.flash > 0) drawFlash(hs.x, hs.y, hs.ang, 36, 0.4);
  if (hs.hp < hs.max) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(hs.x - 22, hs.y - 38, 44, 6);
    const f = hs.hp / hs.max;
    ctx.fillStyle = f > 0.5 ? '#4cd964' : f > 0.25 ? '#ffcc33' : '#ff4d4d'; ctx.fillRect(hs.x - 22, hs.y - 38, 44 * f, 6);
  }
  }

  // bullets
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const b of g.bullets) {
    ctx.strokeStyle = b.color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.restore();

  for (const r of g.rockets) {
    const k = Math.min(1, r.t / r.dur), lift = Math.sin(k * Math.PI) * (r.grenade ? 90 : 30);
    if (r.grenade) {
      ctx.fillStyle = '#2d3a1e'; ctx.beginPath(); ctx.arc(r.x, r.y - lift, 7, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#ffcc33'; ctx.fillRect(r.x - 2, r.y - lift - 9, 4, 4);
      ctx.strokeStyle = 'rgba(255,80,40,0.5)'; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(r.tx, r.ty, r.r, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    } else drawRot(IMG.rocket, r.x, r.y - lift, r.ang + Math.PI / 2, 0.6);
  }

  for (const f of g.fx) {
    if (f.k === 'p') { ctx.globalAlpha = Math.min(1, f.life * 4); ctx.fillStyle = f.c; ctx.fillRect(f.x - f.s / 2, f.y - f.s / 2, f.s, f.s); }
    else if (f.k === 'boom') {
      const k = f.t / 0.45;
      ctx.globalAlpha = 1 - k;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,150,40,0.5)'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.4 + 0.7 * k), 0, 6.283); ctx.fill();
      drawRot(IMG.fire, f.x, f.y - 10, 0, 1.2 + k);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center'; ctx.font = 'bold 18px system-ui';
  for (const t of g.texts) {
    ctx.globalAlpha = Math.max(0, 1 - t.t / 1.3);
    ctx.fillStyle = '#000'; ctx.fillText(t.text, t.x + 1, t.y - t.t * 40 + 2);
    ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y - t.t * 40);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawOffscreenAlerts();
  // coins flying to the counter (screen space)
  for (const c of g.coinsFx) {
    if (c.t < 0) continue;
    const s = worldToScreen(c.wx, c.wy);
    const k = Math.min(1, c.t / 0.6), e = k * k;
    coinIcon(s.x + (W - 112 - s.x) * e, s.y - Math.sin(k * Math.PI) * 40 + (31 - s.y) * e, 8);
  }
  drawJoystick();
  drawHUD();
  drawBar();
}

// red arrows at the screen edge pointing at fences under attack you can't see
function drawOffscreenAlerts() {
  const top = HUD_H + 14, bot = H - BAR_H - 14;
  const points = [];
  for (const f of g.fences.values()) if (f.hitT > 0) points.push([f.mx, f.my]);
  for (const a of g.alerts) points.push([a.x, a.y]);
  const shown = [];
  for (const [x, y] of points) {
    const s = worldToScreen(x, y);
    if (s.x > 0 && s.x < W && s.y > HUD_H && s.y < H - BAR_H) continue;
    const ax = clamp(s.x, 18, W - 18), ay = clamp(s.y, top, bot);
    if (shown.some(p => Math.abs(p[0] - ax) < 40 && Math.abs(p[1] - ay) < 40)) continue;
    shown.push([ax, ay]);
    const ang = Math.atan2(s.y - ay, s.x - ax);
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang);
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(g.time * 10);
    ctx.fillStyle = '#ff3b3b';
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -11); ctx.lineTo(-8, 11); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  // blue arrow back home when the HQ is off screen
  const hq = worldToScreen((HQX + 0.5) * CELL, (HQY + 0.5) * CELL);
  if (hq.x < 0 || hq.x > W || hq.y < HUD_H || hq.y > H - BAR_H) {
    const ax = clamp(hq.x, 24, W - 24), ay = clamp(hq.y, top + 10, bot - 10);
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.atan2(hq.y - ay, hq.x - ax));
    ctx.fillStyle = '#3fd0ff'; ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-8, -13); ctx.lineTo(-8, 13); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#3fd0ff'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('BASE', clamp(ax, 30, W - 30), ay + (ay > H / 2 ? -18 : 26));
  }
}
function drawJoystick() {
  if (!g.joy || !g.joy.dragged) return;
  const j = g.joy;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(j.sox, j.soy, 50, 0, 6.283); ctx.stroke();
  let dx = j.sx - j.sox, dy = j.sy - j.soy; const m = Math.hypot(dx, dy);
  if (m > 50) { dx *= 50 / m; dy *= 50 / m; }
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath(); ctx.arc(j.sox + dx, j.soy + dy, 22, 0, 6.283); ctx.fill();
}

function drawHUD() {
  ctx.fillStyle = 'rgba(10,12,16,0.85)'; ctx.fillRect(0, 0, W, HUD_H);
  ctx.textAlign = 'left'; ctx.fillStyle = '#eef2f5'; ctx.font = 'bold 20px system-ui';
  ctx.fillText('LEVEL ' + g.level, 14, 27);
  ctx.font = '14px system-ui'; ctx.fillStyle = '#9aa6b2';
  ctx.fillText('Wave ' + Math.max(1, g.wave + (g.phase === 'break' ? 1 : 0)) + ' / ' + g.cfg.waves, 14, 49);
  ctx.font = 'bold 14px system-ui';
  for (let i = 0; i < g.base.max; i++) { ctx.fillStyle = i < g.base.hp ? '#ff4d4d' : '#3a434d'; ctx.fillRect(122 + i * 11, 40, 8, 10); }
  ctx.fillStyle = '#9aa6b2'; ctx.fillText('HQ', 122, 30);
  ctx.textAlign = 'right'; ctx.font = 'bold 20px system-ui';
  ctx.fillStyle = '#ff6b6b'; ctx.fillText('☠ ' + g.kills, W - 150, 34);
  roundRect(W - 132, 12, 120, 38, 10); ctx.fillStyle = 'rgba(255,204,51,0.15)'; ctx.fill();
  coinIcon(W - 112, 31, 12);
  ctx.fillStyle = '#ffcc33'; ctx.fillText(Math.floor(g.coins), W - 22, 39);

  if (g.phase === 'wave') {
    const left = g.spawnQueue.length + g.zombies.length;
    ctx.textAlign = 'center'; ctx.font = 'bold 13px system-ui'; ctx.fillStyle = '#ffb4b4';
    ctx.fillText(left + ' zombies left', W / 2, HUD_H + 20);
  }
  if (g.boss) {
    const b = g.boss;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(60, HUD_H + 28, W - 120, 16);
    ctx.fillStyle = '#c0182a'; ctx.fillRect(62, HUD_H + 30, (W - 124) * Math.max(0, b.hp / b.max), 12);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('IRON BRUTE', W / 2, HUD_H + 40);
  }

  ctx.textAlign = 'center';
  if (g.banner) {
    ctx.globalAlpha = Math.min(1, g.banner.t * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, H * 0.26 - 44, W, 88);
    ctx.font = '900 38px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(g.banner.text, W / 2, H * 0.26 + 4);
    if (g.banner.sub) { ctx.font = 'bold 16px system-ui'; ctx.fillStyle = '#ffcc33'; ctx.fillText(g.banner.sub, W / 2, H * 0.26 + 30); }
    ctx.globalAlpha = 1;
  }
  if (g.phase === 'break') {
    const r = startRect();
    ctx.fillStyle = 'rgba(10,12,16,0.75)'; ctx.fillRect(0, r.y - 34, W, r.h + 44);
    ctx.font = '13px system-ui'; ctx.fillStyle = '#dfe6ec';
    ctx.fillText('Walk out to grab crates · tap + to expand · tap ground: turret (' + turretCost() + ')', W / 2, r.y - 14);
    roundRect(r.x, r.y, r.w, r.h, 14); ctx.fillStyle = '#3fd0ff'; ctx.fill();
    ctx.fillStyle = '#081016'; ctx.font = 'bold 20px system-ui';
    ctx.fillText(g.wave === 0 ? '▶ START WAVE 1' : '▶ START WAVE ' + (g.wave + 1), W / 2, r.y + 30);
  }
}
const startRect = () => ({ x: W / 2 - 120, y: H - BAR_H - 58, w: 240, h: 46 });

const BTN = ['recruit', 'power', 'repair', 'grenade'];
function btnInfo(k) {
  switch (k) {
    case 'recruit': { const max = g.soldiers.length >= MAX_SOLDIERS; return { icon: '👤', label: 'Recruit', cost: max ? null : recruitCost(), max }; }
    case 'power': { const max = g.power >= 12; return { icon: '⚡', label: 'Power', cost: max ? null : powerCost(), max }; }
    case 'repair': { const full = fenceMissing() < 1; return { icon: '🪵', label: 'Repair', cost: full ? 0 : repairCost(), full }; }
    case 'grenade': return { icon: '💣', label: 'Grenade', cost: 0, cd: g.grenadeCd };
  }
}
function drawBar() {
  const y0 = H - BAR_H;
  ctx.fillStyle = '#0d1115'; ctx.fillRect(0, y0, W, BAR_H);
  const bw = W / BTN.length;
  BTN.forEach((k, i) => {
    const info = btnInfo(k);
    const x = i * bw + 5, y = y0 + 8, w = bw - 10, h = BAR_H - 16;
    const afford = k === 'grenade' ? info.cd <= 0 : (!info.max && !info.full && g.coins >= info.cost);
    roundRect(x, y, w, h, 12);
    ctx.fillStyle = afford ? '#26323e' : '#171d23'; ctx.fill();
    ctx.strokeStyle = afford ? (k === 'grenade' ? '#ff8a3d' : '#3fd0ff') : '#2a323a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.globalAlpha = afford ? 1 : 0.5;
    ctx.textAlign = 'center';
    ctx.font = '24px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(info.icon, x + w / 2, y + 28);
    ctx.font = 'bold 13px system-ui'; ctx.fillText(info.label, x + w / 2, y + 48);
    ctx.font = 'bold 14px system-ui';
    if (k === 'grenade') {
      ctx.fillStyle = info.cd > 0 ? '#9aa6b2' : '#ff8a3d';
      ctx.fillText(info.cd > 0 ? Math.ceil(info.cd) + 's' : 'READY', x + w / 2, y + 68);
      if (info.cd > 0) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, y, w, h * (info.cd / 14)); }
    } else if (info.max) { ctx.fillStyle = '#9aa6b2'; ctx.fillText('MAX', x + w / 2, y + 68); }
    else if (info.full) { ctx.fillStyle = '#4cd964'; ctx.fillText('FULL', x + w / 2, y + 68); }
    else {
      ctx.fillStyle = g.coins >= info.cost ? '#ffcc33' : '#ff6b6b';
      coinIcon(x + w / 2 - 20, y + 63, 7);
      ctx.fillText(info.cost, x + w / 2 + 8, y + 68);
    }
    ctx.globalAlpha = 1;
  });
}

// ---------- input ----------
function toScreen(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
}
canvas.addEventListener('pointerdown', e => {
  audioInit();
  if (state !== 'play') return;
  e.preventDefault();
  const p = toScreen(e);
  if (p.y > H - BAR_H) {
    const i = Math.floor(p.x / (W / BTN.length));
    if (BTN[i]) tryBuy(BTN[i]);
    return;
  }
  if (g.phase === 'break') {
    const r = startRect();
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) { startWave(); return; }
  }
  if (p.y < HUD_H) return;
  const w = screenToWorld(p.x, p.y);
  g.joy = { id: e.pointerId, sox: p.x, soy: p.y, sx: p.x, sy: p.y, ox: p.x, oy: p.y, x: p.x, y: p.y, t: performance.now(), wx: w.x, wy: w.y, dragged: false };
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
});
canvas.addEventListener('pointermove', e => {
  if (!g || !g.joy || e.pointerId !== g.joy.id) return;
  const p = toScreen(e);
  g.joy.sx = p.x; g.joy.sy = p.y; g.joy.x = p.x; g.joy.y = p.y;
  if (Math.hypot(p.x - g.joy.sox, p.y - g.joy.soy) > TAP_MOVE) g.joy.dragged = true;
});
const endPointer = e => {
  if (!g || !g.joy || e.pointerId !== g.joy.id) return;
  const j = g.joy; g.joy = null;
  if (state === 'play' && !j.dragged && performance.now() - j.t < TAP_MS) handleTap(j.wx, j.wy);
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', e => { if (g) g.joy = null; });

// ---------- screens ----------
const $ = id => document.getElementById(id);
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id);
  $('pauseBtn').style.display = id ? 'none' : 'block';
}
function buildLevels() {
  const el = $('levels'); el.innerHTML = '';
  const n = Math.max(12, save.unlocked + 3);
  for (let i = 1; i <= n; i++) {
    const b = document.createElement('button');
    b.className = 'lv' + (i > save.unlocked ? ' locked' : '') + (i === save.unlocked ? ' cur' : '');
    const st = save.stars[i] || 0;
    b.innerHTML = i + '<small>' + (i > save.unlocked ? '🔒' : st ? '★'.repeat(st) : 'NEW') + '</small>';
    if (i <= save.unlocked) b.onclick = () => { audioInit(); startLevel(i); };
    el.appendChild(b);
  }
}
function startLevel(L) { newGame(L); state = 'play'; show(null); }
function levelWon() {
  state = 'win';
  const stars = g.base.hp >= g.base.max ? 3 : g.base.hp >= 5 ? 2 : 1;
  save.stars[g.level] = Math.max(save.stars[g.level] || 0, stars);
  save.unlocked = Math.max(save.unlocked, g.level + 1);
  save.best = Math.max(save.best, g.level);
  persist();
  $('winStars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  $('winText').textContent = g.kills + ' zombies down · base of ' + g.owned.size + ' tiles · squad of ' + (g.soldiers.length + 1);
  sfx('win');
  show('win');
}
function levelLost() {
  state = 'lose';
  $('loseText').textContent = 'You reached wave ' + g.wave + ' of ' + g.cfg.waves + ' and took down ' + g.kills + ' zombies.';
  sfx('lose'); buzz(300);
  show('lose');
}
function pause() { if (state === 'play') { state = 'paused'; if (g) g.joy = null; show('pause'); } }

$('playBtn').onclick = () => { audioInit(); startLevel(save.unlocked); };
$('helpBtn').onclick = () => show('help');
$('helpBack').onclick = () => show('menu');
$('soundBtn').onclick = () => { save.sound = !save.sound; persist(); $('soundBtn').textContent = 'Sound: ' + (save.sound ? 'On' : 'Off'); };
$('soundBtn').textContent = 'Sound: ' + (save.sound ? 'On' : 'Off');
$('pauseBtn').onclick = pause;
$('resumeBtn').onclick = () => { state = 'play'; show(null); };
$('restartBtn').onclick = () => startLevel(g.level);
$('quitBtn').onclick = toMenu;
$('nextBtn').onclick = () => startLevel(g.level + 1);
$('winMenuBtn').onclick = toMenu;
$('retryBtn').onclick = () => startLevel(g.level);
$('loseMenuBtn').onclick = toMenu;
function toMenu() { state = 'menu'; buildLevels(); $('playBtn').textContent = 'Play level ' + save.unlocked; show('menu'); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
// Android Back button (called by the app wrapper). Returns true when the game handled it.
window.androidBack = () => {
  if (state === 'play') { pause(); return true; }
  if (state === 'paused') { state = 'play'; show(null); return true; }
  if (state === 'menu' && !$('help').classList.contains('show')) return false;
  toMenu(); return true;
};

// ---------- loop ----------
let last = 0;
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0);
  last = t;
  if (state === 'play') update(dt);
  if (g) draw();
  requestAnimationFrame(frame);
}

loadAll().then(() => {
  buildSprites();
  layout();
  newGame(save.unlocked);
  toMenu();
  requestAnimationFrame(frame);
});
})();
