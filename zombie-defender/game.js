/* Last Gate Defender — offline zombie wave defense for phones.
   Art: Kenney.nl (CC0). Sound: synthesized with WebAudio (no files). */
(() => {
'use strict';

// ---------- constants ----------
const W = 540;          // world width (height adapts to the phone's aspect ratio)
const BAR_H = 104;      // bottom action bar
const HUD_H = 64;
const MAX_SOLDIERS = 6;
const SLOT_X = [62, 168, 372, 478];
const FORMATION = [[-58, 26], [58, 26], [-112, 8], [112, 8], [-30, 72], [30, 72]];

// ---------- canvas / scaling ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let H = 960, scale = 1, dpr = 1;
let wallY, baseY, zoneTop, zoneBot;

function layout() {
  const cw = window.innerWidth, ch = window.innerHeight;
  H = Math.round(Math.min(1200, Math.max(820, W * ch / cw)));
  scale = Math.min(cw / W, ch / H);
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.style.width = Math.round(W * scale) + 'px';
  canvas.style.height = Math.round(H * scale) + 'px';
  canvas.width = Math.round(W * scale * dpr);
  canvas.height = Math.round(H * scale * dpr);
  baseY = H - BAR_H - 46;
  wallY = H - BAR_H - 250;
  zoneTop = wallY + 46;
  zoneBot = baseY - 34;
  const r = canvas.getBoundingClientRect();
  const pb = document.getElementById('pauseBtn');
  pb.style.left = (r.left + 8) + 'px';
  pb.style.top = (r.top + HUD_H + 8) + 'px';
  bgCanvas = null; // rebuild background
}
window.addEventListener('resize', layout);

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
  x.globalAlpha = alpha;
  x.fillStyle = color;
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
  const gap = { shot: 0.045, hit: 0.06, die: 0.05, coin: 0.06, wall: 0.25, boom: 0.08 }[name] || 0;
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
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

// ---------- game state ----------
let g = null;
let state = 'menu'; // menu | play | paused | win | lose

function levelConfig(L) {
  return {
    waves: Math.min(3 + Math.floor(L / 2), 7),
    hpMul: 1 + 0.32 * (L - 1),
    wallMax: 380 + 70 * (L - 1),
  };
}

function newGame(level) {
  const cfg = levelConfig(level);
  g = {
    level, cfg, wave: 0, phase: 'break', breakT: 4, coins: 30, kills: 0, earned: 0,
    wall: { hp: cfg.wallMax, max: cfg.wallMax, hitT: 0 },
    base: { hp: 10, max: 10 },
    hero: { x: W / 2, y: (zoneTop + zoneBot) / 2, ang: -Math.PI / 2, cd: 0, flash: 0, tx: W / 2, ty: (zoneTop + zoneBot) / 2 },
    soldiers: [], turrets: [null, null, null, null],
    zombies: [], bullets: [], rockets: [], fx: [], decals: [], texts: [],
    power: 0, grenadeCd: 0, spawnQueue: [], spawnT: 0, shake: 0, banner: null, time: 0, boss: null,
  };
}

function heroStats() {
  const p = g.power;
  return { dmg: 1 * Math.pow(1.28, p), rate: 4 * Math.pow(1.1, p), range: 520 };
}
function soldierStats() {
  const p = g.power;
  return { dmg: 0.9 * Math.pow(1.28, p), rate: 2.6 * Math.pow(1.1, p), range: 470 };
}
function turretStats(lvl) {
  const p = Math.pow(1.15, g.power);
  return [null,
    { dmg: 1 * p, rate: 5, range: 400, rocket: 0 },
    { dmg: 1 * p, rate: 9, range: 430, rocket: 0 },
    { dmg: 1.2 * p, rate: 10, range: 470, rocket: 1.1 }][lvl];
}

// ---------- costs / actions ----------
const recruitCost = () => [40, 70, 110, 160, 220, 300][g.soldiers.length] || Infinity;
function turretAction() {
  const empty = g.turrets.findIndex(t => !t);
  if (empty >= 0) {
    const built = g.turrets.filter(Boolean).length;
    return { label: 'Turret', cost: 70 + 45 * built, slot: empty, up: false };
  }
  let best = -1;
  g.turrets.forEach((t, i) => { if (t.lvl < 3 && (best < 0 || t.lvl < g.turrets[best].lvl)) best = i; });
  if (best < 0) return { label: 'Turret', cost: Infinity, slot: -1, max: true };
  return { label: 'Upgrade', cost: 130 * g.turrets[best].lvl, slot: best, up: true };
}
const powerCost = () => Math.round(50 * Math.pow(1.55, g.power));
const repairCost = () => 30 + 10 * g.level;

function tryBuy(kind) {
  let cost, ok = true;
  if (kind === 'recruit') {
    cost = recruitCost(); if (g.soldiers.length >= MAX_SOLDIERS) ok = false;
  } else if (kind === 'turret') {
    cost = turretAction().cost;
  } else if (kind === 'power') {
    cost = powerCost(); if (g.power >= 12) ok = false;
  } else if (kind === 'repair') {
    cost = repairCost(); if (g.wall.hp >= g.wall.max) ok = false;
  } else if (kind === 'grenade') {
    if (g.grenadeCd > 0 || !g.zombies.length) { sfx('deny'); return; }
    throwGrenade(); return;
  }
  if (!ok || !(g.coins >= cost)) { sfx('deny'); return; }
  g.coins -= cost; sfx('buy');
  if (kind === 'recruit') {
    const i = g.soldiers.length;
    const off = FORMATION[i];
    g.soldiers.push({ x: g.hero.x + off[0], y: g.hero.y + off[1], ang: -Math.PI / 2, cd: rand(0, 0.4), flash: 0, idx: i, spr: 'soldier' + (1 + (i % 4)) });
    floatText(g.hero.x, g.hero.y - 40, 'Soldier joined!', '#4cd964');
  } else if (kind === 'turret') {
    const a = turretAction();
    if (a.up) { g.turrets[a.slot].lvl++; floatText(SLOT_X[a.slot], wallY + 40, 'Turret Lv' + g.turrets[a.slot].lvl, '#3fd0ff'); }
    else { g.turrets[a.slot] = { lvl: 1, ang: -Math.PI / 2, cd: 0, rcd: 0, flash: 0 }; floatText(SLOT_X[a.slot], wallY + 40, 'Turret built', '#3fd0ff'); }
  } else if (kind === 'power') {
    g.power++; floatText(g.hero.x, g.hero.y - 40, 'POWER ' + (g.power + 1), '#ffcc33');
  } else if (kind === 'repair') {
    g.wall.hp = Math.min(g.wall.max, g.wall.hp + g.wall.max * 0.4);
    floatText(W / 2, wallY - 30, 'Wall repaired', '#4cd964');
  }
}

function throwGrenade() {
  // aim at the densest cluster
  let best = null, bestN = -1;
  for (const z of g.zombies) {
    if (z.y < HUD_H) continue;
    let n = 0;
    for (const o of g.zombies) if (Math.abs(o.x - z.x) < 80 && Math.abs(o.y - z.y) < 80) n++;
    if (n > bestN) { bestN = n; best = z; }
  }
  if (!best) { sfx('deny'); return; }
  g.grenadeCd = 14;
  g.rockets.push({ x: g.hero.x, y: g.hero.y, tx: best.x, ty: best.y, sx: g.hero.x, sy: g.hero.y, t: 0, dur: 0.55, grenade: true, dmg: 14 * Math.pow(1.25, g.power) * g.cfg.hpMul, r: 105 });
}

// ---------- waves ----------
function startWave() {
  g.wave++;
  g.phase = 'wave';
  const L = g.level, w = g.wave, last = w === g.cfg.waves;
  const q = [];
  const count = Math.round(16 + 6 * L + 7 * w);
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    let type = 'walker';
    if ((L >= 2 || w >= 2) && r < 0.18 + 0.02 * L) type = 'runner';
    else if ((L >= 3 || w >= 3) && r < 0.28 + 0.02 * L) type = 'brute';
    else if (L >= 4 && r < 0.36 + 0.015 * L) type = 'spitter';
    q.push(type);
  }
  if (last) {
    if (L === 1) { q.splice(Math.floor(q.length * 0.6), 0, 'brute', 'brute'); }
    else q.splice(Math.floor(q.length * 0.5), 0, 'boss');
  }
  // occasional horde burst
  g.spawnQueue = q;
  g.spawnGap = Math.max(0.18, 1.0 - 0.05 * L - 0.06 * w);
  g.spawnT = 0.5;
  g.banner = { text: last ? 'FINAL WAVE' : 'WAVE ' + w, sub: last && L > 1 ? 'Boss incoming!' : '', t: 2.2 };
  sfx('wave');
}

const ZT = {
  walker: { hp: 3, sp: [30, 44], dps: 3, coin: 3, r: 16, sc: 1.2, dmgBase: 1 },
  runner: { hp: 2, sp: [72, 92], dps: 3, coin: 4, r: 15, sc: 1.15, dmgBase: 1 },
  brute: { hp: 16, sp: [22, 28], dps: 11, coin: 12, r: 25, sc: 1.8, dmgBase: 3 },
  spitter: { hp: 5, sp: [36, 44], dps: 6, coin: 7, r: 16, sc: 1.3, dmgBase: 1 },
  boss: { hp: 240, sp: [17, 19], dps: 45, coin: 90, r: 38, sc: 2.3, dmgBase: 10 },
};
function spawnZombie(type) {
  const t = ZT[type];
  const hp = t.hp * g.cfg.hpMul * (1 + 0.07 * (g.wave - 1));
  const x = type === 'boss' ? W / 2 : rand(28, W - 28);
  const z = {
    type, x, y: -30, hp, max: hp, sp: rand(t.sp[0], t.sp[1]), r: t.r, sc: t.sc, dps: t.dps * (1 + 0.12 * (g.level - 1)),
    coin: t.coin, hitT: 0, wob: rand(0, 6.28), stopY: wallY - 14 - rand(0, type === 'boss' ? 0 : 60) - t.r * 0.5,
    tx: clamp(x + rand(-60, 60), 24, W - 24), atk: false, dmgBase: t.dmgBase,
  };
  g.zombies.push(z);
  if (type === 'boss') g.boss = z;
}

// ---------- combat ----------
function pickTarget(x, y, range) {
  let best = null, bestScore = -Infinity;
  const r2 = range * range;
  for (const z of g.zombies) {
    if (z.y < HUD_H - 10 || z.hp <= 0) continue;
    const d = (z.x - x) ** 2 + (z.y - y) ** 2;
    if (d > r2) continue;
    const score = z.y * 1.0 - Math.sqrt(d) * 0.35 + (z.type === 'boss' ? 40 : 0);
    if (score > bestScore) { bestScore = score; best = z; }
  }
  return best;
}
function fire(src, target, dmg, color, spread = 0.05, muzzle = 26) {
  const lead = target.atk ? 0 : 0.12;
  const ang = Math.atan2(target.y + target.sp * lead - src.y, target.x - src.x) + rand(-spread, spread);
  src.ang = ang;
  const mx = src.x + Math.cos(ang) * muzzle, my = src.y + Math.sin(ang) * muzzle;
  g.bullets.push({ x: mx, y: my, px: mx, py: my, vx: Math.cos(ang) * 950, vy: Math.sin(ang) * 950, dmg, life: 0.7, color });
  src.flash = 0.05;
  sfx('shot');
}
function hurt(z, dmg) {
  if (z.hp <= 0) return;
  z.hp -= dmg; z.hitT = 0.07;
  if (z.hp <= 0) kill(z);
}
function kill(z) {
  g.kills++;
  const c = Math.round(z.coin * (1 + 0.1 * (g.level - 1)));
  g.coins += c; g.earned += c;
  g.decals.push({ x: z.x, y: z.y, a: rand(0, 6.28), s: z.sc * rand(0.6, 0.9), img: z.type === 'brute' || z.type === 'spitter' ? 'green' : (Math.random() < 0.5 ? 'blood' : 'blood2'), life: 10 });
  if (g.decals.length > 70) g.decals.shift();
  for (let i = 0; i < 6; i++) g.fx.push({ k: 'p', x: z.x, y: z.y, vx: rand(-120, 120), vy: rand(-120, 120), life: rand(0.2, 0.45), c: '#8b1010', s: rand(2, 4) });
  g.fx.push({ k: 'coin', x: z.x, y: z.y, t: 0 });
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

  // phase control
  if (g.phase === 'break') {
    g.breakT -= dt;
    if (g.breakT <= 0) startWave();
  } else if (g.phase === 'wave') {
    if (g.spawnQueue.length) {
      g.spawnT -= dt;
      if (g.spawnT <= 0) {
        const burst = Math.random() < 0.12 ? Math.min(5, g.spawnQueue.length) : 1;
        for (let i = 0; i < burst; i++) spawnZombie(g.spawnQueue.shift());
        g.spawnT = g.spawnGap * rand(0.6, 1.4);
      }
    } else if (!g.zombies.length) {
      const bonus = 15 + 6 * g.wave + 3 * g.level;
      g.coins += bonus; g.earned += bonus;
      if (g.wave >= g.cfg.waves) return levelWon();
      g.phase = 'break'; g.breakT = 7;
      g.banner = { text: 'WAVE CLEARED', sub: '+' + bonus + ' coins', t: 2 };
    }
  }

  // hero movement
  const h = g.hero;
  const hx = g.hero.tx - h.x, hy = g.hero.ty - h.y, hd = Math.hypot(hx, hy);
  const spd = 300;
  if (hd > 2) { const m = Math.min(hd, spd * dt); h.x += hx / hd * m; h.y += hy / hd * m; }
  h.x = clamp(h.x, 26, W - 26); h.y = clamp(h.y, zoneTop, zoneBot);

  // shooters
  const hs = heroStats();
  h.cd -= dt; h.flash -= dt;
  const ht = pickTarget(h.x, h.y, hs.range);
  if (ht) { if (h.cd <= 0) { fire(h, ht, hs.dmg, '#7fe8ff', 0.04, 28); h.cd = 1 / hs.rate; } }
  else h.ang += (-Math.PI / 2 - h.ang) * Math.min(1, dt * 4);

  const ss = soldierStats();
  for (const s of g.soldiers) {
    const off = FORMATION[s.idx];
    const tx = clamp(h.x + off[0], 24, W - 24), ty = clamp(h.y + off[1], zoneTop - 6, zoneBot + 20);
    s.x += (tx - s.x) * Math.min(1, dt * 5); s.y += (ty - s.y) * Math.min(1, dt * 5);
    s.cd -= dt; s.flash -= dt;
    const t = pickTarget(s.x, s.y, ss.range);
    if (t && s.cd <= 0) { fire(s, t, ss.dmg, '#ffe27a', 0.07, 26); s.cd = 1 / ss.rate * rand(0.9, 1.1); }
  }

  g.turrets.forEach((t, i) => {
    if (!t) return;
    const st = turretStats(t.lvl);
    const src = { x: SLOT_X[i], y: wallY + 40, ang: t.ang, flash: 0 };
    t.cd -= dt; t.rcd -= dt; t.flash -= dt;
    const tg = pickTarget(src.x, src.y, st.range);
    if (tg) {
      if (t.cd <= 0) { fire(src, tg, st.dmg, '#9dffb0', 0.06, 22); t.ang = src.ang; t.flash = 0.05; t.cd = 1 / st.rate; }
      if (st.rocket && t.rcd <= 0) {
        g.rockets.push({ x: src.x, y: src.y, sx: src.x, sy: src.y, tx: tg.x, ty: tg.y + 10, t: 0, dur: 0.6, dmg: 5 * Math.pow(1.2, g.power), r: 60 });
        t.rcd = 1 / st.rocket;
      }
    }
  });

  // bullets
  for (const b of g.bullets) {
    b.px = b.x; b.py = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (b.y < -20 || b.x < -20 || b.x > W + 20) { b.life = 0; continue; }
    for (const z of g.zombies) {
      if (z.hp <= 0) continue;
      // segment-circle test
      const r = z.r;
      const ex = b.x - b.px, ey = b.y - b.py;
      const fx = b.px - z.x, fy = b.py - z.y;
      const a = ex * ex + ey * ey, bb = 2 * (fx * ex + fy * ey), c = fx * fx + fy * fy - r * r;
      let disc = bb * bb - 4 * a * c;
      if (disc < 0) continue;
      disc = Math.sqrt(disc);
      const t1 = (-bb - disc) / (2 * a), t2 = (-bb + disc) / (2 * a);
      if ((t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1) || (t1 < 0 && t2 > 1)) {
        hurt(z, b.dmg);
        g.fx.push({ k: 'p', x: b.x, y: b.y, vx: rand(-60, 60), vy: rand(-90, -20), life: 0.18, c: '#b01818', s: 2.5 });
        b.life = 0; break;
      }
    }
  }
  g.bullets = g.bullets.filter(b => b.life > 0);

  // rockets & grenades (arc toward ground point)
  for (const r of g.rockets) {
    r.t += dt;
    const k = Math.min(1, r.t / r.dur);
    r.x = r.sx + (r.tx - r.sx) * k; r.y = r.sy + (r.ty - r.sy) * k;
    r.ang = Math.atan2(r.ty - r.sy, r.tx - r.sx);
    if (k >= 1) { r.done = true; explode(r.tx, r.ty, r.dmg, r.r); if (r.grenade) buzz(40); }
  }
  g.rockets = g.rockets.filter(r => !r.done);

  // zombies
  let wallHitting = false;
  for (const z of g.zombies) {
    z.hitT -= dt;
    if (z.hp <= 0) continue;
    const wallUp = g.wall.hp > 0;
    if (wallUp && z.y >= z.stopY) {
      z.atk = true; wallHitting = true;
      g.wall.hp -= z.dps * dt;
      z.y = z.stopY + Math.sin(g.time * 10 + z.wob) * 1.5;
    } else {
      z.atk = false;
      z.wob += dt * 3;
      const slow = z.hitT > 0 ? 0.55 : 1;
      z.y += z.sp * dt * slow;
      z.x += (z.tx - z.x) * dt * 0.4 + Math.sin(z.wob) * 10 * dt;
      if (!wallUp && z.y > wallY) z.tx = clamp(z.tx + (h.x - z.tx) * dt * 0.3, 24, W - 24);
      if (z.y >= baseY) {
        g.base.hp -= z.dmgBase; z.hp = 0; z.gone = true;
        g.shake = 12; sfx('base'); buzz(80);
        floatText(z.x, baseY - 20, '-' + z.dmgBase, '#ff4d4d');
        if (z === g.boss) g.boss = null;
      }
    }
  }
  if (wallHitting) { g.wall.hitT -= dt; if (g.wall.hitT <= 0) { sfx('wall'); g.wall.hitT = 0.6; } }
  if (g.wall.hp <= 0 && !g.wall.broken) {
    g.wall.hp = 0; g.wall.broken = true; g.shake = 16; buzz([60, 40, 120]);
    g.banner = { text: 'WALL BROKEN!', sub: 'Repair it fast!', t: 2 };
    for (let x = 30; x < W; x += 60) explode(x, wallY, 0, 0, true);
  }
  if (g.wall.hp > 0) g.wall.broken = false;
  g.zombies = g.zombies.filter(z => z.hp > 0);

  // light separation so the horde spreads out
  const zs = g.zombies;
  for (let i = 0; i < zs.length; i++) {
    const a = zs[i];
    for (let j = i + 1; j < zs.length; j++) {
      const b = zs[j];
      const dy = a.y - b.y; if (dy > 40 || dy < -40) continue;
      const dx = a.x - b.x, rr = (a.r + b.r) * 0.8;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.01) {
        const d = Math.sqrt(d2), push = (rr - d) * 0.5 / d;
        a.x += dx * push; b.x -= dx * push;
        if (!a.atk) a.y += dy * push * 0.3; if (!b.atk) b.y -= dy * push * 0.3;
      }
    }
    a.x = clamp(a.x, 16, W - 16);
  }

  // fx
  for (const f of g.fx) {
    if (f.k === 'p') { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.9; f.vy *= 0.9; f.life -= dt; }
    else if (f.k === 'boom') { f.t += dt; if (f.t > 0.45) f.life = -1; }
    else if (f.k === 'coin') {
      f.t += dt;
      if (f.t > 0.55) { f.life = -1; sfx('coin'); }
    }
  }
  g.fx = g.fx.filter(f => f.k === 'p' ? f.life > 0 : f.life !== -1);
  if (g.fx.length > 500) g.fx.splice(0, g.fx.length - 500);
  for (const d of g.decals) d.life -= dt;
  g.decals = g.decals.filter(d => d.life > 0);
  for (const t of g.texts) t.t += dt;
  g.texts = g.texts.filter(t => t.t < 1.2);

  if (g.base.hp <= 0) levelLost();
}

// ---------- drawing ----------
let bgCanvas = null;
function buildBackground() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = W; bgCanvas.height = H;
  const b = bgCanvas.getContext('2d');
  const R = rng(1234);
  for (let y = 0; y < wallY; y += 64) for (let x = 0; x < W; x += 64) b.drawImage(IMG.grass, x, y);
  // dirt road down the middle and a dirt band in front of the wall
  for (let y = 0; y < wallY; y += 64) for (let x = 150; x < 390; x += 64) b.drawImage(IMG.dirt, x, y);
  for (let y = wallY - 130; y < wallY + 10; y += 64) for (let x = 0; x < W; x += 64) b.drawImage(IMG.dirt, x, y);
  // soften road edges
  b.fillStyle = 'rgba(0,0,0,0.08)';
  for (let i = 0; i < 160; i++) b.fillRect(R() * W, R() * wallY, 3, 3);
  // base yard
  for (let y = wallY; y < H; y += 64) for (let x = 0; x < W; x += 64) b.drawImage(IMG.stone, x, y);
  b.fillStyle = 'rgba(10,14,18,0.25)'; b.fillRect(0, wallY, W, H - wallY);
  // decor on the sides
  const decor = ['bush', 'bushs', 'rock1', 'rock2', 'rock3', 'bushs'];
  for (let i = 0; i < 22; i++) {
    const side = R() < 0.5;
    const x = side ? R() * 120 + 6 : W - 126 + R() * 120;
    const y = HUD_H - 30 + R() * (wallY - 230);
    const im = IMG[decor[Math.floor(R() * decor.length)]];
    const s = 0.6 + R() * 0.6;
    b.drawImage(im, x - 32 * s, y - 32 * s, 64 * s, 64 * s);
  }
  // fog at the top where the horde comes from
  const fog = b.createLinearGradient(0, 0, 0, 220);
  fog.addColorStop(0, 'rgba(10,12,20,0.75)'); fog.addColorStop(1, 'rgba(10,12,20,0)');
  b.fillStyle = fog; b.fillRect(0, 0, W, 220);
  // bunker (base) at the bottom
  const by = baseY + 6;
  b.fillStyle = '#20262d'; b.fillRect(0, by, W, H - by);
  for (let x = 0; x < W; x += 54) b.drawImage(IMG.block2, x, by - 2, 54, 54);
  b.fillStyle = 'rgba(63,208,255,0.85)'; b.fillRect(0, by - 4, W, 4);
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
function coinIcon(x, y, r) {
  ctx.fillStyle = '#b8860b'; ctx.beginPath(); ctx.arc(x, y + 1.5, r, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#ffcc33'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#fff2a8'; ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.3, 0, 6.283); ctx.fill();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function draw() {
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  if (!bgCanvas) buildBackground();
  ctx.save();
  if (g.shake > 0) ctx.translate(rand(-g.shake, g.shake) * 0.5, rand(-g.shake, g.shake) * 0.5);
  ctx.drawImage(bgCanvas, 0, 0);

  // decals
  for (const d of g.decals) {
    ctx.globalAlpha = Math.min(1, d.life / 3) * 0.85;
    drawRot(SPR[d.img], d.x, d.y, d.a, d.s);
  }
  ctx.globalAlpha = 1;

  // wall
  const wf = g.wall.hp / g.wall.max;
  if (g.wall.hp > 0) {
    for (let x = 0, i = 0; x < W; x += 45, i++) {
      ctx.drawImage(IMG.block, x - 2, wallY - 24, 49, 49);
    }
    if (wf < 0.66) {
      ctx.strokeStyle = 'rgba(20,20,20,0.7)'; ctx.lineWidth = 2;
      const R = rng(77);
      const cracks = wf < 0.33 ? 26 : 12;
      for (let i = 0; i < cracks; i++) {
        const cx = R() * W, cy = wallY - 18 + R() * 36;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R() * 16 - 8, cy + R() * 14 - 7); ctx.lineTo(cx + R() * 22 - 11, cy + R() * 20 - 10); ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(255,60,60,' + (1 - wf) * 0.25 + ')'; ctx.fillRect(0, wallY - 24, W, 48);
    // energy strip
    ctx.fillStyle = 'rgba(63,208,255,' + (0.4 + 0.5 * wf) + ')'; ctx.fillRect(0, wallY - 3, W * wf, 6);
  } else {
    const R = rng(99);
    for (let x = 10; x < W; x += 38) drawRot(IMG[['rock1', 'rock2', 'rock3'][Math.floor(R() * 3)]], x, wallY + R() * 14 - 7, R() * 6, 0.6);
  }

  // turret slots
  g.turrets.forEach((t, i) => {
    const x = SLOT_X[i], y = wallY + 40;
    if (!t) {
      ctx.globalAlpha = 0.35; ctx.drawImage(IMG.tbase, x - 26, y - 26, 52, 52); ctx.globalAlpha = 1;
      return;
    }
    ctx.drawImage(IMG.tbase, x - 30, y - 30, 60, 60);
    const gun = t.lvl === 1 ? IMG.tgun : t.lvl === 2 ? IMG.tdouble : IMG.tcannon;
    drawRot(gun, x, y, t.ang + Math.PI / 2, 0.9, 0.5, 0.62);
    if (t.flash > 0) drawFlash(x, y, t.ang, 34, 0.3);
    ctx.fillStyle = '#3fd0ff'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('★'.repeat(t.lvl), x, y + 36);
  });

  // zombies (sorted for overlap)
  g.zombies.sort((a, b) => a.y - b.y);
  for (const z of g.zombies) {
    if (z.y < -40) continue;
    shadow(z.x, z.y, z.r * 0.9);
    const ang = Math.PI / 2 + Math.sin(z.wob * 2) * 0.12 + (z.atk ? Math.sin(g.time * 12 + z.wob) * 0.15 : 0);
    const img = z.hitT > 0 ? SPR[z.type + '_hit'] : SPR[z.type];
    drawRot(img, z.x, z.y, ang, z.sc);
    if (z.hp < z.max && z.type !== 'boss') {
      const w = 26 * z.sc;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(z.x - w / 2, z.y - 26 * z.sc, w, 4);
      ctx.fillStyle = '#ff4d4d'; ctx.fillRect(z.x - w / 2, z.y - 26 * z.sc, w * Math.max(0, z.hp / z.max), 4);
    }
  }

  // soldiers & hero
  const hs = g.hero;
  for (const s of g.soldiers) {
    shadow(s.x, s.y, 14);
    drawRot(IMG[s.spr], s.x, s.y, s.ang, 0.95, 0.35, 0.5);
    if (s.flash > 0) drawFlash(s.x, s.y, s.ang, 30, 0.28);
  }
  // hero ring
  ctx.strokeStyle = 'rgba(76,217,100,0.85)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(hs.x, hs.y, 24, g.time * 3, g.time * 3 + 4.4); ctx.stroke();
  shadow(hs.x, hs.y, 16);
  drawRot(g.power >= 3 ? IMG.hero_machine : IMG.hero_gun, hs.x, hs.y, hs.ang, 1.1, 0.35, 0.5);
  if (hs.flash > 0) drawFlash(hs.x, hs.y, hs.ang, 36, 0.4);

  // bullets (glowing tracers)
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const b of g.bullets) {
    ctx.strokeStyle = b.color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.restore();

  // rockets / grenades
  for (const r of g.rockets) {
    const k = Math.min(1, r.t / r.dur), lift = Math.sin(k * Math.PI) * (r.grenade ? 90 : 30);
    if (r.grenade) {
      ctx.fillStyle = '#2d3a1e'; ctx.beginPath(); ctx.arc(r.x, r.y - lift, 7, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#ffcc33'; ctx.fillRect(r.x - 2, r.y - lift - 9, 4, 4);
      ctx.strokeStyle = 'rgba(255,80,40,0.5)'; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(r.tx, r.ty, r.r, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    } else drawRot(IMG.rocket, r.x, r.y - lift, r.ang + Math.PI / 2, 0.6);
  }

  // fx
  for (const f of g.fx) {
    if (f.k === 'p') { ctx.globalAlpha = Math.min(1, f.life * 4); ctx.fillStyle = f.c; ctx.fillRect(f.x - f.s / 2, f.y - f.s / 2, f.s, f.s); }
    else if (f.k === 'boom') {
      const k = f.t / 0.45;
      ctx.globalAlpha = 1 - k;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,150,40,0.5)'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.4 + 0.7 * k), 0, 6.283); ctx.fill();
      drawRot(IMG.fire, f.x, f.y - 10, 0, 1.2 + k);
      ctx.restore();
    } else if (f.k === 'coin') {
      const k = Math.min(1, f.t / 0.55), e = k * k;
      const x = f.x + (W - 130 - f.x) * e, y = f.y - Math.sin(k * Math.PI) * 40 + (30 - f.y) * e;
      ctx.globalAlpha = 1;
      coinIcon(x, y, 9);
    }
  }
  ctx.globalAlpha = 1;

  // floating texts
  ctx.textAlign = 'center'; ctx.font = 'bold 18px system-ui';
  for (const t of g.texts) {
    ctx.globalAlpha = 1 - t.t / 1.2;
    ctx.fillStyle = '#000'; ctx.fillText(t.text, t.x + 1, t.y - t.t * 40 + 2);
    ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y - t.t * 40);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawHUD();
  drawBar();
}

function drawHUD() {
  ctx.fillStyle = 'rgba(10,12,16,0.78)'; ctx.fillRect(0, 0, W, HUD_H);
  ctx.textAlign = 'left'; ctx.fillStyle = '#eef2f5'; ctx.font = 'bold 20px system-ui';
  ctx.fillText('LEVEL ' + g.level, 14, 27);
  ctx.font = '14px system-ui'; ctx.fillStyle = '#9aa6b2';
  ctx.fillText('Wave ' + Math.max(1, g.wave) + ' / ' + g.cfg.waves, 14, 49);
  // base hearts
  ctx.font = 'bold 14px system-ui';
  for (let i = 0; i < g.base.max; i++) { ctx.fillStyle = i < g.base.hp ? '#ff4d4d' : '#3a434d'; ctx.fillRect(122 + i * 11, 40, 8, 10); }
  ctx.fillStyle = '#9aa6b2'; ctx.fillText('BASE', 122, 30);
  // kills
  ctx.textAlign = 'right'; ctx.font = 'bold 20px system-ui';
  ctx.fillStyle = '#ff6b6b'; ctx.fillText('☠ ' + g.kills, W - 150, 34);
  // coins
  roundRect(W - 132, 12, 120, 38, 10); ctx.fillStyle = 'rgba(255,204,51,0.15)'; ctx.fill();
  coinIcon(W - 112, 31, 12);
  ctx.fillStyle = '#ffcc33'; ctx.fillText(Math.floor(g.coins), W - 22, 39);

  // wall bar
  const wf = g.wall.hp / g.wall.max;
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, HUD_H, W, 6);
  ctx.fillStyle = wf > 0.5 ? '#3fd0ff' : wf > 0.25 ? '#ffcc33' : '#ff4d4d'; ctx.fillRect(0, HUD_H, W * wf, 6);

  // boss bar
  if (g.boss) {
    const b = g.boss;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(60, HUD_H + 16, W - 120, 16);
    ctx.fillStyle = '#c0182a'; ctx.fillRect(62, HUD_H + 18, (W - 124) * Math.max(0, b.hp / b.max), 12);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('IRON BRUTE', W / 2, HUD_H + 28);
  }

  // banner / next-wave button
  ctx.textAlign = 'center';
  if (g.banner) {
    const a = Math.min(1, g.banner.t * 2);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, H * 0.3 - 44, W, 84);
    ctx.font = '900 40px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(g.banner.text, W / 2, H * 0.3 + 6);
    if (g.banner.sub) { ctx.font = 'bold 17px system-ui'; ctx.fillStyle = '#ffcc33'; ctx.fillText(g.banner.sub, W / 2, H * 0.3 + 32); }
    ctx.globalAlpha = 1;
  }
  if (g.phase === 'break') {
    const r = nextWaveRect();
    roundRect(r.x, r.y, r.w, r.h, 14); ctx.fillStyle = 'rgba(63,208,255,0.92)'; ctx.fill();
    ctx.fillStyle = '#081016'; ctx.font = 'bold 20px system-ui';
    ctx.fillText((g.wave === 0 ? '▶ START' : '▶ NEXT WAVE') + '  ' + Math.ceil(g.breakT), W / 2, r.y + 31);
    if (g.wave === 0 && g.level === 1) {
      ctx.font = '15px system-ui'; ctx.fillStyle = '#fff';
      ctx.fillText('Drag to move · Your team shoots automatically', W / 2, r.y + r.h + 26);
    }
  }
}
function nextWaveRect() { return { x: W / 2 - 115, y: H * 0.42, w: 230, h: 48 }; }

const BTN = ['recruit', 'turret', 'power', 'repair', 'grenade'];
function btnInfo(k) {
  switch (k) {
    case 'recruit': { const max = g.soldiers.length >= MAX_SOLDIERS; return { icon: '👤', label: 'Recruit', cost: max ? null : recruitCost(), sub: g.soldiers.length + 1 + '/7', max }; }
    case 'turret': { const a = turretAction(); return { icon: '🔫', label: a.label, cost: a.max ? null : a.cost, max: a.max }; }
    case 'power': { const max = g.power >= 12; return { icon: '⚡', label: 'Power', cost: max ? null : powerCost(), sub: 'Lv' + (g.power + 1), max }; }
    case 'repair': { const full = g.wall.hp >= g.wall.max; return { icon: '🧱', label: 'Repair', cost: repairCost(), full }; }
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
    ctx.font = '26px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(info.icon, x + w / 2, y + 32);
    ctx.font = 'bold 13px system-ui'; ctx.fillText(info.label, x + w / 2, y + 52);
    ctx.font = 'bold 14px system-ui';
    if (k === 'grenade') {
      ctx.fillStyle = info.cd > 0 ? '#9aa6b2' : '#ff8a3d';
      ctx.fillText(info.cd > 0 ? Math.ceil(info.cd) + 's' : 'READY', x + w / 2, y + 72);
      if (info.cd > 0) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, y, w, h * (info.cd / 14)); }
    } else if (info.max) { ctx.fillStyle = '#9aa6b2'; ctx.fillText('MAX', x + w / 2, y + 72); }
    else if (info.full) { ctx.fillStyle = '#4cd964'; ctx.fillText('FULL', x + w / 2, y + 72); }
    else {
      ctx.fillStyle = g.coins >= info.cost ? '#ffcc33' : '#ff6b6b';
      coinIcon(x + w / 2 - 20, y + 67, 7);
      ctx.fillText(info.cost, x + w / 2 + 8, y + 72);
    }
    ctx.globalAlpha = 1;
  });
}

// ---------- input ----------
let pointerDown = false;
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
}
canvas.addEventListener('pointerdown', e => {
  audioInit();
  if (state !== 'play') return;
  e.preventDefault();
  const p = toWorld(e);
  if (p.y > H - BAR_H) {
    const i = Math.floor(p.x / (W / BTN.length));
    if (BTN[i]) tryBuy(BTN[i]);
    return;
  }
  if (g.phase === 'break') {
    const r = nextWaveRect();
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) { g.breakT = 0; return; }
  }
  pointerDown = true;
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  setHeroTarget(p);
});
canvas.addEventListener('pointermove', e => { if (pointerDown && state === 'play') setHeroTarget(toWorld(e)); });
const up = () => { pointerDown = false; };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
function setHeroTarget(p) {
  // finger can be anywhere: map vertical position into the defense zone, keep the hero just above the finger
  g.hero.tx = clamp(p.x, 26, W - 26);
  g.hero.ty = clamp(p.y - 40, zoneTop, zoneBot);
}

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
function startLevel(L) {
  newGame(L);
  state = 'play';
  show(null);
}
function levelWon() {
  state = 'win';
  const stars = g.base.hp >= g.base.max ? 3 : g.base.hp >= 5 ? 2 : 1;
  save.stars[g.level] = Math.max(save.stars[g.level] || 0, stars);
  save.unlocked = Math.max(save.unlocked, g.level + 1);
  save.best = Math.max(save.best, g.level);
  persist();
  $('winStars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  $('winText').textContent = g.kills + ' zombies down · ' + g.earned + ' coins earned · squad of ' + (g.soldiers.length + 1);
  sfx('win');
  show('win');
}
function levelLost() {
  state = 'lose';
  $('loseText').textContent = 'You reached wave ' + g.wave + ' of ' + g.cfg.waves + ' and took down ' + g.kills + ' zombies.';
  sfx('lose'); buzz(300);
  show('lose');
}
function pause() { if (state === 'play') { state = 'paused'; show('pause'); } }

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
  if (state === 'menu' && !document.getElementById('help').classList.contains('show')) return false;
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
  newGame(save.unlocked); // demo field behind the menu
  toMenu();
  requestAnimationFrame(frame);
});
})();
