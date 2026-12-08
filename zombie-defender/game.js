/* Last Gate Defender — offline zombie base defense for phones.
   Open map, zombies from every side, expandable palisade base, towers, units and air support.
   In-game art: Kenney.nl (CC0) + drawn shapes. Menu icons: cut from the player's reference sheet.
   Sound: synthesized with WebAudio (no files). */
(() => {
'use strict';

// ---------- constants ----------
const W = 540;
const BAR_H = 96;
const HUD_H = 64;
const BASE_ZOOM = 0.86;
let ZOOM = BASE_ZOOM;
const CELL = 80;
const COLS = 17, ROWS = 23;
const WW = COLS * CELL, WH = ROWS * CELL;
const HQX = 8, HQY = 11, WR = 5;
const MAX_SOLDIERS = 6;
// Command Center floors: each floor built on top adds a bonus
const HQ_FLOORS = [
  null,
  { name: 'Command Center', desc: 'Your HQ. Build floors on top of it.' },
  { name: 'Workshop', cost: 300, desc: 'Engineers repair 50% faster, and you can have 6 of them.' },
  { name: 'Quarters', cost: 500, desc: 'Room for 8 soldiers in your squad, and +2 HQ lives.' },
  { name: 'Command Deck', cost: 800, desc: 'Land makes 25% more coins, +2 HQ lives, and a sign on the roof.' },
];
const hqLvl = () => (g && g.hqLvl) || 1;
const maxSoldiers = () => MAX_SOLDIERS + (hqLvl() >= 3 ? 2 : 0);
const maxEngineers = () => hqLvl() >= 2 ? 6 : 4;
const hqLives = () => 10 + (hqLvl() >= 3 ? 2 : 0) + (hqLvl() >= 4 ? 2 : 0);
function buildHQFloor() {
  const n = hqLvl() + 1, F = HQ_FLOORS[n];
  if (!F || !spend(F.cost)) return sfx('deny');
  g.hqLvl = n; const add = hqLives() - g.base.max; g.base.max += add; g.base.hp += add;
  floatText((HQX + 0.5) * CELL, HQY * CELL - 60, F.name + ' built!', '#3fd0ff'); sfx('build'); buzz(40);
  for (let i = 0; i < 4; i++) g.fx.push({ k: 'star', x: (HQX + 0.5) * CELL + rand(-30, 30), y: HQY * CELL - 40 * n + rand(-20, 20), t: -i * 0.12, life: 1 });
}
const FORMATION = [[-46, 30], [46, 30], [-40, -34], [40, -34], [0, 52], [0, -56], [-70, 0], [70, 0]];
const TAP_MOVE = 10, TAP_MS = 250;
const JOY_R = 52;
const joyCenter = () => ({ x: 78, y: H - BAR_H - 212 });
const TEST = /[?&]test\b/.test(location.search);

// ---------- catalogue ----------
const DEF = {
  gun:      { cat: 'tower', name: 'Gun Tower', icon: 'tower_gun', cost: 60, hp: 220, range: 320, dmg: 1, rate: 4.5, desc: 'Machine gun. Upgrades into a Gatling Tower, then adds rockets.' },
  gatling:  { cat: 'legacy', name: 'Gatling Tower', icon: 'tower_gatling', cost: 110, hp: 240, range: 290, dmg: 0.6, rate: 18, desc: 'Spins up into a bullet storm.' },
  missile:  { cat: 'tower', name: 'Missile Tower', icon: 'tower_missile', cost: 150, hp: 220, range: 440, dmg: 6, rate: 0.7, splash: 50, desc: 'Homing missiles with splash.' },
  cleanser: { cat: 'tower', name: 'Cleanser', icon: 'tower_cleanser', cost: 90, hp: 260, range: 170, desc: 'Sprays foam that dissolves blight around it.' },
  laser:    { cat: 'tower', name: 'Laser Tower', icon: 'tower_laser', cost: 160, hp: 200, range: 330, dmg: 7, dps: true, desc: 'Constant beam. Melts big zombies.' },
  tesla:    { cat: 'tower', name: 'Tesla Tower', icon: 'tower_tesla', cost: 170, hp: 220, range: 250, dmg: 4, rate: 1, chain: 4, desc: 'Lightning jumps between zombies.' },
  cannon:   { cat: 'tower', name: 'Cannon Tower', icon: 'tower_cannon', cost: 130, hp: 280, range: 350, dmg: 8, rate: 0.65, splash: 60, desc: 'Heavy shells with splash.' },
  mortar:   { cat: 'tower', name: 'Mortar Tower', icon: 'tower_mortar', cost: 180, hp: 240, range: 640, minRange: 130, dmg: 12, rate: 0.4, splash: 95, desc: 'Huge range and blasts. Can\'t hit close.' },
  sniper:   { cat: 'tower', name: 'Sniper Tower', icon: 'tower_sniper', cost: 140, hp: 200, range: 700, dmg: 30, rate: 0.45, desc: 'Picks off the toughest zombie.' },
  wall:     { cat: 'legacy', name: 'Wall', icon: 'struct_wall', cost: 25, hp: 600, desc: 'Tough block zombies must break.' },
  gate:     { cat: 'legacy', name: 'Gate', icon: 'struct_gate', cost: 45, hp: 450, regen: 6, desc: 'Armoured barrier your team walks through. Upgrade it to make it repair itself.' },
  bunker:   { cat: 'base', name: 'Bunker', icon: 'struct_bunker', cost: 140, hp: 1000, desc: 'Soldiers garrison inside (4, +1 per level): safe from zombies, +90 range, +25% damage.' },
  shield:   { cat: 'base', name: 'Shield Generator', icon: 'struct_shield', cost: 200, hp: 320, radius: 210, desc: 'Halves damage to fences and buildings nearby.' },
  radar:    { cat: 'base', name: 'Radar', icon: 'ut_radar', cost: 120, hp: 200, radius: 260, desc: 'Towers nearby get +25% range.' },
  core:     { cat: 'base', name: 'Energy Core', icon: 'ut_core', cost: 150, hp: 260, income: 5, radius: 200, desc: 'Makes coins and powers towers nearby: +25% fire rate.' },
  tank:     { cat: 'unit', name: 'Tank', icon: 'unit_tank', cost: 180, hp: 340, range: 300, dmg: 7, rate: 0.7, splash: 55, speed: 55, r: 22, desc: 'Armoured cannon. Guards its post.' },
  apc:      { cat: 'unit', name: 'APC', icon: 'unit_apc', cost: 140, hp: 280, range: 280, dmg: 0.8, rate: 6, speed: 80, r: 22, desc: 'Fast armoured machine gun.' },
  mech:     { cat: 'unit', name: 'Mech', icon: 'unit_mech', cost: 220, hp: 460, range: 300, dmg: 1.1, rate: 8, speed: 45, r: 22, desc: 'Walking twin-gun fortress.' },
  artillery:{ cat: 'unit', name: 'Artillery', icon: 'unit_artillery', cost: 170, hp: 170, range: 580, minRange: 100, dmg: 11, rate: 0.32, splash: 85, speed: 0, r: 20, desc: 'Long-range shells. Stays put.' },
  rocket:   { cat: 'unit', name: 'Rocket Launcher', icon: 'unit_rocket', cost: 190, hp: 200, range: 470, dmg: 3.5, rate: 0.2, splash: 40, salvo: 6, speed: 35, r: 20, desc: 'Salvo of 6 homing rockets.' },
  engineer: { cat: 'unit', name: 'Engineer', icon: 'unit_engineer', cost: 75, hp: 90, speed: 110, r: 13, max: 4, desc: 'Repairs walls, buildings and units, rebuilds broken walls, and upgrades walls between waves.' },
  bus:      { cat: 'unit', name: 'Plough Bus', icon: 'unit_bus', cost: 160, hp: 520, range: 260, dmg: 45, rate: 1.6, speed: 150, r: 30, desc: 'Rams zombies with its plough and knocks them flying.' },
  drone:    { cat: 'unit', name: 'Combat Drone', icon: 'unit_drone', cost: 90, hp: 70, range: 220, dmg: 0.7, rate: 5, speed: 170, r: 14, fly: true, desc: 'Flies. Zombies can\'t reach it.' },
};
const ABIL = {
  fighter:  { name: 'Fighter Jet', icon: 'air_fighter', cost: 60, cd: 20, desc: 'Strafing run along a line.' },
  heli:     { name: 'Helicopter', icon: 'air_heli', cost: 90, cd: 35, desc: 'Hovers and fires for 12 s.' },
  gunship:  { name: 'Gunship', icon: 'air_gunship', cost: 140, cd: 50, desc: 'Circles and shells for 10 s.' },
  bomber:   { name: 'Bomber', icon: 'air_bomber', cost: 120, cd: 40, desc: 'Carpet-bombs a line.' },
  airstrike:{ name: 'Airstrike', icon: 'sp_airstrike', cost: 100, cd: 35, desc: 'Three jets bomb an area.' },
  missile:  { name: 'Missile Strike', icon: 'sp_missile', cost: 120, cd: 40, desc: 'Six missiles rain down.' },
  orbital:  { name: 'Orbital Strike', icon: 'sp_orbital', cost: 160, cd: 60, desc: 'Satellite beam. Leaves fire.' },
  emp:      { name: 'EMP Blast', icon: 'sp_emp', cost: 80, cd: 30, desc: 'Stuns zombies for 4 s.' },
  nuke:     { name: 'Nuke', icon: 'sp_nuke', cost: 400, cd: 150, desc: 'Wipes out a huge area.' },
  swarm:    { name: 'Drone Swarm', icon: 'sp_swarm', cost: 110, cd: 45, desc: '8 drones fight for 20 s.' },
  repair:   { name: 'Repair Drone', icon: 'sp_repair', cost: 70, cd: 30, desc: 'Fixes fences and buildings.' },
  supply:   { name: 'Supply Drop', icon: 'sp_supply', cost: 0, cd: 60, desc: 'Free crate: coins, health, ammo, power.' },
};
const AIR_IDS = ['fighter', 'heli', 'gunship', 'bomber'];
const SPECIAL_IDS = ['airstrike', 'missile', 'orbital', 'emp', 'nuke', 'swarm', 'repair', 'supply'];
const MAX_LVL = 3;
// some buildings change into something new as they level up
const LEVEL_NAMES = { gun: ['Gun Tower', 'Gatling Tower', 'Gatling Tower Mk II'] };
const levelName = (o, lvl = o.lvl) => (LEVEL_NAMES[o.type] || [])[lvl - 1] || DEF[o.type].name;
const isGatling = s => s.type === 'gatling' || (s.type === 'gun' && s.lvl >= 2);

const PONDS = [
  { x: 3.2 * CELL, y: 4.5 * CELL, rx: 120, ry: 80 },
  { x: 13.6 * CELL, y: 18.2 * CELL, rx: 140, ry: 90 },
  { x: 14.0 * CELL, y: 5.0 * CELL, rx: 90, ry: 70 },
  { x: 2.8 * CELL, y: 18.6 * CELL, rx: 100, ry: 75 },
];
const inPond = (x, y) => PONDS.some(p => ((x - p.x) / p.rx) ** 2 + ((y - p.y) / p.ry) ** 2 < 1);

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
  const sh = document.getElementById('sheet');
  sh.style.left = r.left + 'px'; sh.style.width = r.width + 'px';
}
window.addEventListener('resize', layout);
const viewH = () => H - HUD_H - BAR_H;

// ---------- assets ----------
const IMG = {};
const ART = {};
const artSrc = n => (window.ASSET_DATA && window.ASSET_DATA['art/' + n]) || 'art/' + n + '.png';
const NAMES = ['hero_gun', 'hero_machine', 'soldier1', 'soldier2', 'soldier3', 'soldier4', 'zombie1', 'zombie2', 'robot',
  'grass', 'dirt', 'stone', 'sand', 'block', 'block2', 'bush', 'bushs', 'rock1', 'rock2', 'rock3',
  'tbase', 'tgun', 'tdouble', 'tcannon', 'rocket', 'rocket2', 'splat', 'splat2', 'spark', 'fire',
  'k_tankBody_blue', 'k_tankBlue_barrel1', 'k_tankBlue_barrel3', 'k_tankBody_dark', 'k_tankDark_barrel2',
  'k_tankBody_sand', 'k_tankSand_barrel3', 'k_tankBody_green', 'k_tankGreen_barrel2', 'k_tankBody_huge',
  'k_explosion1', 'k_explosion2', 'k_explosion3', 'k_explosion4', 'k_explosion5',
  'k_explosionSmoke1', 'k_explosionSmoke3', 'k_explosionSmoke5', 'k_sandbagBeige', 'k_crateMetal', 'k_crateWood',
  'k_barrelRed_top', 'k_oilSpill_large', 'k_tileSand_roadNorth', 'k_tileSand_roadEast',
  'k_playerShip1_blue', 'k_playerShip2_blue', 'k_playerShip3_blue', 'k_laserBlue',
  'td_133', 'td_204', 'td_205', 'td_206', 'td_226', 'td_227', 'td_228', 'td_229', 'td_270', 'td_271'];
const ICONS = [...new Set([...Object.values(DEF).map(d => d.icon), ...Object.values(ABIL).map(a => a.icon)])];
const assetSrc = n => (window.ASSET_DATA && window.ASSET_DATA['assets/' + n]) || 'assets/' + n + '.png';
const iconSrc = n => (window.ASSET_DATA && window.ASSET_DATA['icons/' + n]) || 'icons/' + n + '.png';
function loadImg(src) {
  return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}
function loadAll() {
  const art = Object.entries(window.ART_INFO || {}).flatMap(([k, info]) => {
    ART[k] = { origin: info.origin, muzzle: info.muzzle, box: info.box, anims: {} };
    const ps = [loadImg(artSrc(k)).then(im => { ART[k].img = im; })];
    for (const [an, v] of Object.entries(info.anims)) { ART[k].anims[an] = { n: v.n, fps: v.fps, loop: v.loop }; ps.push(loadImg(artSrc(k + '_' + an)).then(im => { ART[k].anims[an].img = im; })); }
    return ps;
  });
  return Promise.all([...NAMES.map(n => loadImg(assetSrc(n)).then(im => { IMG[n] = im; })), ...art]);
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
  SPR.mech = tinted(IMG.robot, '#2a6cff', 0.35);
  SPR.mech_hit = tinted(IMG.robot, '#ffffff', 0.7);
  SPR.engineer = tinted(IMG.soldier3, '#ff9a1a', 0.4);
  const puff = (inner, outer) => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(26, 26, 4, 32, 32, 31);
    gr.addColorStop(0, inner); gr.addColorStop(0.6, outer); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.beginPath(); x.arc(32, 32, 31, 0, 6.283); x.fill();
    return c;
  };
  SPR.puff = puff('rgba(215,215,220,0.95)', 'rgba(150,150,158,0.55)');
  SPR.dust = puff('rgba(226,196,150,0.95)', 'rgba(170,130,85,0.55)');
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 8, 64, 64, 62);
  gr.addColorStop(0, 'rgba(25,15,10,0.85)'); gr.addColorStop(0.55, 'rgba(60,35,20,0.6)'); gr.addColorStop(0.8, 'rgba(120,80,45,0.35)'); gr.addColorStop(1, 'rgba(120,80,45,0)');
  x.fillStyle = gr; x.beginPath(); x.arc(64, 64, 62, 0, 6.283); x.fill();
  SPR.crater = c;
  const r = document.createElement('canvas'); r.width = r.height = 96;
  const rx = r.getContext('2d'); const R = rng(5);
  for (let i = 0; i < 9; i++) {
    const im = IMG[['rock1', 'rock2', 'rock3'][i % 3]], s = 0.35 + R() * 0.3;
    rx.save(); rx.translate(20 + R() * 56, 20 + R() * 56); rx.rotate(R() * 6); rx.drawImage(im, -32 * s, -32 * s, 64 * s, 64 * s); rx.restore();
  }
  SPR.rubble = r;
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
  const gap = { shot: 0.045, die: 0.05, coin: 0.06, wall: 0.25, boom: 0.08, build: 0.05, zap: 0.08, laser: 0.3, missile: 0.08, snipe: 0.1, jet: 0.5 }[name] || 0;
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
    case 'bigboom': noise(1.4, 200, 0.8, 'lowpass'); break;
    case 'buy': tone(500, 1000, 0.15, 0.08, 'triangle'); break;
    case 'build': noise(0.15, 700, 0.2, 'lowpass'); tone(300, 600, 0.12, 0.05, 'triangle'); break;
    case 'deny': tone(200, 140, 0.12, 0.06, 'square'); break;
    case 'wave': tone(220, 330, 0.5, 0.08, 'sawtooth'); break;
    case 'win': tone(523, 1046, 0.6, 0.1, 'triangle'); break;
    case 'lose': tone(300, 70, 0.9, 0.12, 'sawtooth'); break;
    case 'base': tone(120, 50, 0.3, 0.15, 'square'); break;
    case 'zap': noise(0.12, 4000, 0.12, 'highpass'); tone(1800, 300, 0.1, 0.04, 'sawtooth'); break;
    case 'laser': tone(900, 880, 0.3, 0.025, 'sawtooth'); break;
    case 'missile': noise(0.25, 1200, 0.12); break;
    case 'snipe': noise(0.12, 900, 0.25, 'lowpass'); tone(1200, 200, 0.08, 0.05, 'square'); break;
    case 'jet': noise(1.0, 900, 0.18); break;
    case 'siren': tone(400, 900, 1.2, 0.07, 'sawtooth'); break;
    case 'emp': tone(120, 1200, 0.5, 0.08, 'sine'); break;
    case 'pickup': tone(700, 1400, 0.15, 0.07, 'triangle'); break;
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
const lerpAngle = (a, b, t) => { const d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * Math.min(1, t); };

// ---------- game state ----------
let g = null;
let state = 'menu';

function levelConfig(L) {
  return { waves: Math.min(3 + Math.floor(L / 2), 7), hpMul: 1 + 0.32 * (L - 1), fenceMax: 170 + 35 * (L - 1) };
}

function newGame(level) {
  const cfg = levelConfig(level);
  g = {
    level, cfg, wave: 0, phase: 'break', coins: 90, kills: 0, earned: 0,
    base: { hp: 10, max: 10 },
    owned: new Set(), fences: new Map(), structs: new Map(), loot: new Map(),
    hero: { x: (HQX + 0.5) * CELL, y: (HQY + 1.5) * CELL, ang: -Math.PI / 2, cd: 0, flash: 0, hp: 100, max: 100, hurtT: 0, dead: false, respawnT: 0 },
    soldiers: [], zombies: [], bullets: [], lobs: [], missiles: [], units: [], air: [], fires: [], bolts: [], tracers: [], pickups: [],
    fx: [], decals: [], dmgNums: [], corpses: [], steps: [], stepT: 0, scrap: [], carry: 0, texts: [], coinsFx: [], alerts: [],
    power: 0, grenadeCd: 0, spawnQueue: [], spawnT: 0, marks: [], estT: 0, breakT: 0, padPaid: new Map(), padT: 0, padKey: '', padBank: 0, flyCoins: [], crates: [], headCrates: [], flyCrates: [], crateKills: 0, xp: 0, xpLvl: 0, cardPick: null, rescues: [], say: null, sayQ: [], said: {}, night: false, cardQueue: 0, bossDue: false,
    perk: { dmg: 1, rate: 1, multi: 0, range: 1, speed: 1, magnet: 1, crit: 0, coin: 1 }, shake: 0, flash: 0, banner: null, time: 0, boss: null,
    cam: { x: 0, y: 0 }, joy: null, squadMode: save.squadMode || 'guard', engAuto: save.engAuto !== false, abCd: {}, buff: { ammo: 0, power: 0 }, targeting: null, uiOpen: false, nextId: 1, abStats: {},
  };
  for (let x = HQX - 1; x <= HQX + 1; x++) for (let y = HQY - 1; y <= HQY + 2; y++) g.owned.add(ck(x, y));
  rebuildFences(); buildLongWall();
  g.night = level % 3 === 0;
  resetBlight(); placeNests(level); seedBlight();
  g.stage = 'land'; g.landT = 2.6; g.targetTiles = 20; g.incomeAcc = 0;
  const R = rng(level * 7919 + 13);
  let tries = 0;
  while (g.loot.size < 9 && tries++ < 400) {
    const x = HQX + Math.round((R() - 0.5) * 10), y = HQY + Math.round((R() - 0.5) * 12);
    const d = Math.max(Math.abs(x - HQX), Math.abs(y - HQY - 0.5));
    if (d < 2.5 || !inBuildArea(x, y) || g.owned.has(ck(x, y)) || inPond((x + 0.5) * CELL, (y + 0.5) * CELL)) continue;
    g.loot.set(ck(x, y), Math.round((25 + R() * 35) * (1 + 0.2 * (level - 1))));
  }
  {
    const R2 = rng(level * 3301 + 5); let n = level >= 3 ? 3 : 2, tries = 0;
    while (g.rescues.length < n && tries++ < 300) {
      const cx = 1 + Math.floor(R2() * (COLS - 2)), cy = WR + 1 + Math.floor(R2() * (ROWS - WR - 3));
      const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
      if (Math.abs(cx - HQX) < 4 && Math.abs(cy - HQY) < 4) continue;
      if (inPond(x, y) || g.loot.has(ck(cx, cy)) || g.rescues.some(r => Math.hypot(r.x - x, r.y - y) < 300)) continue;
      g.rescues.push({ x, y, n: 1 + Math.floor(R2() * 2), t: 0, seed: R2() * 6 });
    }
  }
  g.cam.x = g.hero.x; g.cam.y = g.hero.y;
  g.banner = { text: 'LEVEL ' + level, sub: 'Tap your ground to build · 📡 for air support', t: 2.6 };
}
const inBuildArea = (x, y) => x >= 1 && y >= WR && x < COLS - 1 && y < ROWS - 1;
// ---------- the long wall: one steel wall across the whole map, with tower sockets built into it ----------
const isSocket = (cx, cy) => cy === WR && cx % 3 === 1 && cx >= 1 && cx <= COLS - 2;
const SOCKETS = []; for (let cx = 1; cx <= COLS - 2; cx++) if (isSocket(cx, WR)) SOCKETS.push(cx);
function buildLongWall() {
  const max = Math.round(g.cfg.fenceMax * 5);
  g.lwall = [];
  for (let cx = 0; cx < COLS; cx++) {
    const x1 = cx * CELL, y1 = WR * CELL;
    g.lwall.push({ long: true, key: 'LW' + cx, cx, hp: max, max, hitT: 0, tier: 2, horiz: true, x1, y1, x2: x1 + CELL, y2: y1, mx: x1 + CELL / 2, my: y1, socket: isSocket(cx, WR) });
  }
}
// where a zombie comes out: the far side of the wall, in the left, middle or right third
function frontPoint(dir) {
  const third = dir === 5 ? 0 : dir === 7 ? 2 : 1, w = WW / 3;
  return { x: rand(third * w + 50, (third + 1) * w - 50), y: rand(60, WR * CELL - 170) };
}

// ---------- fences ----------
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
      const horiz = d === 0 || d === 2;
      const ex = d === 1 ? cx + 1 : cx, ey = d === 2 ? cy + 1 : cy;
      let f = old.get(key);
      if (!f) { const tier = g.fenceTier || 1; f = { hp: fenceMaxFor(tier), max: fenceMaxFor(tier), hitT: 0, tier, key }; }
      f.horiz = horiz; f.key = key;
      f.x1 = ex * CELL; f.y1 = ey * CELL;
      f.x2 = f.x1 + (horiz ? CELL : 0); f.y2 = f.y1 + (horiz ? 0 : CELL);
      f.mx = (f.x1 + f.x2) / 2; f.my = (f.y1 + f.y2) / 2;
      next.set(key, f);
    });
  }
  g.fences = next;
}
// fence levels: 1 wooden palisade, 2 solid steel wall, 3 reinforced wall that repairs itself
const FENCE_TIERS = [null, { name: 'Wooden Palisade', hpMul: 1 }, { name: 'Solid Wall', hpMul: 2.5 }, { name: 'Reinforced Wall', hpMul: 4, regen: 0.03 }];
const fenceMaxFor = tier => Math.round(g.cfg.fenceMax * FENCE_TIERS[tier].hpMul);
const fenceUpCost = f => f.tier >= 3 ? Infinity : (f.tier === 1 ? 30 + 5 * g.level : 60 + 10 * g.level);
function upgradeFence(f) {
  if (f.tier >= 3) return false;
  f.tier++; const m = fenceMaxFor(f.tier); f.hp = m; f.max = m;
  return true;
}
function isFrontier(cx, cy) {
  if (g.owned.has(ck(cx, cy)) || !inBuildArea(cx, cy)) return false;
  if (g.maxTiles && g.owned.size >= g.maxTiles) return false;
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
const inBase = (x, y) => g.owned.has(ck(cellOf(x), cellOf(y)));

// ---------- stats ----------
const buffRate = () => g.buff.ammo > 0 ? 2 : 1;
const buffDmg = () => g.buff.power > 0 ? 2 : 1;
function newSoldier(i, x, y) { return { x, y, ang: -Math.PI / 2, cd: rand(0, 0.4), flash: 0, idx: i, spr: 'soldier' + (1 + (i % 4)), hp: 60, max: 60, hurtT: 0, bunker: null, inside: false }; }
const bunkerCap = b => 3 + b.lvl;
function heroStats() { const p = g.power, k = g.perk; return { dmg: Math.pow(1.28, p) * buffDmg() * k.dmg, rate: 4 * Math.pow(1.1, p) * buffRate() * k.rate, range: 340 * k.range }; }
function soldierStats() { const p = g.power; return { dmg: 0.9 * Math.pow(1.28, p) * buffDmg(), rate: 2.6 * Math.pow(1.1, p) * buffRate(), range: 310 }; }
function lv(o) {
  return { dmg: Math.pow(1.6, o.lvl - 1) * Math.pow(1.15, g.power), range: Math.pow(1.1, o.lvl - 1), hp: Math.pow(1.45, o.lvl - 1) };
}
const abilPower = () => g.cfg.hpMul * Math.pow(1.1, g.power);
function radarBonus(x, y) {
  let b = 1;
  for (const s of g._radars || []) if (Math.hypot(s.x - x, s.y - y) < DEF.radar.radius * lv(s).range) b = Math.max(b, 1.15 + 0.1 * s.lvl);
  return b;
}
function coreBoost(x, y) {
  let b = 1;
  for (const c of g._cores || []) if (Math.hypot(c.x - x, c.y - y) < DEF.core.radius * lv(c).range) b = Math.max(b, 1.2 + 0.05 * c.lvl);
  return b;
}
function shieldMul(x, y) {
  let m = 1;
  for (const s of g._shields || []) if (Math.hypot(s.x - x, s.y - y) < DEF.shield.radius * lv(s).range) { m = Math.min(m, 0.6 - 0.1 * s.lvl); s.glow = 0.3; s.absorbed = (s.absorbed || 0) + 1; }
  return m;
}

// ---------- costs / economy ----------
const recruitCost = () => [40, 70, 110, 160, 220, 300, 380, 460][g.soldiers.length] || Infinity;
const powerCost = () => Math.round(50 * Math.pow(1.55, g.power));
const expandCost = () => 30 + 3 * g.level;   // same price for every tile (and its wall) in a level
const upgradeCost = o => Math.round(DEF[o.type].cost * 0.9 * o.lvl);
const sellValue = o => Math.round(o.invested * 0.5);
function fenceMissing() { let m = 0; for (const f of g.fences.values()) m += f.max - Math.max(0, f.hp); for (const f of g.lwall || []) m += (f.max - Math.max(0, f.hp)) * 0.5; return m; }
const repairCost = () => 10 + Math.ceil(fenceMissing() / 14);

function spend(cost) {
  if (!(g.coins >= cost)) { sfx('deny'); return false; }
  g.coins -= cost; return true;
}
function tryBuy(kind) {
  if (g.stage !== 'assault' && (kind === 'recruit' || kind === 'support')) { floatText(g.hero.x, g.hero.y - 40, 'Unlocks when the base is established', '#ffcc33'); return sfx('deny'); }
  if (kind === 'recruit') {
    if (g.soldiers.length >= maxSoldiers() || !spend(recruitCost())) return sfx('deny');
    const i = g.soldiers.length;
    g.soldiers.push(newSoldier(i, g.hero.x, g.hero.y));
    floatText(g.hero.x, g.hero.y - 40, 'Soldier joined!', '#4cd964'); sfx('buy');
  } else if (kind === 'power') {
    if (g.power >= 12 || !spend(powerCost())) return sfx('deny');
    g.power++; floatText(g.hero.x, g.hero.y - 40, 'POWER ' + (g.power + 1), '#ffcc33'); sfx('buy');
  } else if (kind === 'repair') {
    if (fenceMissing() < 1 || !spend(repairCost())) return sfx('deny');
    for (const f of g.fences.values()) f.hp = f.max;
    for (const f of g.lwall || []) f.hp = f.max;
    floatText(g.hero.x, g.hero.y - 40, 'Walls repaired', '#4cd964'); sfx('build');
  } else if (kind === 'grenade') {
    if (g.grenadeCd > 0) return sfx('deny');
    throwGrenade();
  } else if (kind === 'support') {
    if (g.targeting) { g.targeting = null; return; }
    openSupport();
  }
}

// ---------- placing things ----------
function placeStruct(type, cx, cy, free, quiet) {
  const d = DEF[type], key = ck(cx, cy);
  if ((!g.owned.has(key) && !isSocket(cx, cy)) || g.structs.has(key) || (cx === HQX && cy === HQY)) return null;
  if (isSocket(cx, cy) && !free && DEF[type].cat !== 'tower') return null;
  if (!free && !spend(d.cost)) return null;
  const s = { id: g.nextId++, type, cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, lvl: 1, hp: d.hp, max: d.hp,
    ang: -Math.PI / 2, cd: 0.3, rcd: 0, flash: 0, invested: free ? 0 : d.cost, dmgDone: 0, shots: 0, fireT: 0, flip: false };
  if (isSocket(cx, cy)) { s.y = WR * CELL + 4; s.socket = true; }
  g.structs.set(key, s);
  if (quiet) return s;
  floatText(s.x, s.y - 30, d.name, '#3fd0ff'); sfx('build'); goldPillar(s.x, s.y);
  for (let i = 0; i < 10; i++) g.fx.push({ k: 'smoke', x: s.x + rand(-30, 30), y: s.y + rand(-30, 30), vx: rand(-20, 20), vy: rand(-30, -5), life: rand(0.5, 0.9), s: rand(0.3, 0.6) });
  return s;
}
function deployUnit(type, x, y, opts = {}) {
  const d = DEF[type];
  if (!opts.free && !spend(d.cost)) return null;
  const u = { id: g.nextId++, type, x, y, hx: x, hy: y, lvl: 1, hp: d.hp, max: d.hp, ang: -Math.PI / 2, body: -Math.PI / 2,
    cd: 0.5, flash: 0, fireT: 0, flip: false, t: 0, seed: Math.random() * 6, invested: opts.free ? 0 : d.cost, dmgDone: 0, shots: 0, life: opts.life, temp: !!opts.life, salvo: 0, salvoT: 0, side: 1 };
  if (opts.lvl) { u.lvl = opts.lvl; u.max = u.hp = d.hp * lv(u).hp; }
  g.units.push(u);
  if (!opts.quiet) { floatText(x, y - 34, d.name + ' deployed', '#3fd0ff'); sfx('build'); }
  return u;
}
function upgrade(o) {
  if (o.lvl >= MAX_LVL) return sfx('deny');
  const c = upgradeCost(o);
  if (!spend(c)) return;
  o.invested += c;
  const before = lv(o).hp;
  o.lvl++;
  const k = lv(o).hp / before;
  o.max *= k; o.hp = Math.min(o.max, o.hp * k + o.max * 0.25);
  floatText(o.x, o.y - 34, levelName(o) === DEF[o.type].name ? 'Level ' + o.lvl : levelName(o) + '!', '#3fd0ff'); sfx('build');
  g.fx.push({ k: 'ring', x: o.x, y: o.y, t: 0, r: 60, c: '63,208,255' }); goldPillar(o.x, o.y);
}
// a column of golden light where something is built or upgraded; the hero glows too
function goldPillar(x, y) {
  g.fx.push({ k: 'pillar', x, y: y + 20, t: 0 });
  g.heroGlow = 1;
  for (let i = 0; i < 14; i++) g.fx.push({ k: 'p', x: x + rand(-30, 30), y: y + rand(-10, 20), vx: rand(-20, 20), vy: rand(-160, -60), life: rand(0.6, 1.1), c: Math.random() < 0.5 ? '#ffe680' : '#ffb830', s: rand(2, 4) });
}
function sell(o) {
  const v = sellValue(o);
  g.coins += v;
  if (o.cx !== undefined) g.structs.delete(ck(o.cx, o.cy)); else { o.hp = 0; o.sold = true; }
  floatText(o.x, o.y - 30, '+' + v, '#ffcc33'); sfx('coin');
}

function handleTap(wx, wy) {
  if (g.targeting) { castAbility(g.targeting, wx, wy); g.targeting = null; return; }
  let best = null, bd = 34;
  for (const u of g.units) { const d = Math.hypot(u.x - wx, u.y - wy); if (d < bd && !u.temp) { bd = d; best = u; } }
  if (best) return openInfo(best);
  let fb = null, fd = 20;
  for (const f of g.fences.values()) {
    const d = f.horiz ? (wx >= f.x1 - 4 && wx <= f.x2 + 4 ? Math.abs(wy - f.y1) : 99) : (wy >= f.y1 - 4 && wy <= f.y2 + 4 ? Math.abs(wx - f.x1) : 99);
    if (d < fd) { fd = d; fb = f; }
  }
  if (fb) return openFence(fb);
  const cx = cellOf(wx), cy = cellOf(wy), key = ck(cx, cy);
  if (isSocket(cx, cy) && !g.owned.has(key)) { const st = g.structs.get(key); return st ? openInfo(st) : openBuild(cx, cy); }
  if (g.owned.has(key)) {
    if (cx === HQX && cy === HQY) return openHQ();
    const s = g.structs.get(key);
    if (s) return openInfo(s);
    return openBuild(cx, cy);
  }
  if (isFrontier(cx, cy)) {
    if (g.zombies.some(z => cellOf(z.x) === cx && cellOf(z.y) === cy)) { floatText(wx, wy, 'Zombies in the way!', '#ff6b6b'); return sfx('deny'); }
    if (blightAt((cx + 0.5) * CELL, (cy + 0.5) * CELL) > 1.5) { floatText(wx, wy, 'Clear the blight first!', '#c070ff'); return sfx('deny'); }
    const c = Math.ceil(Math.max(0, expandCost() - (g.padPaid.get(key) || 0)));
    if (!spend(c)) return floatText(wx, wy, 'Need ' + c + ' coins', '#ff6b6b');
    claimTile(cx, cy, wx, wy);
  }
}
function claimTile(cx, cy, wx, wy) {
  const key = ck(cx, cy);
  g.padPaid.delete(key);
  {
    g.owned.add(key); rebuildFences(); sfx('build');
    g.fx.push({ k: 'star', x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, t: 0, life: 1 });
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
  lob(g.hero, best.x, best.y, 0.55, 14 * Math.pow(1.25, g.power) * g.cfg.hpMul, 105, 'grenade', { arc: 90 });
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
    if (type !== 'brute') q.push(type, type, type);   // hordes: four small zombies for every regular one
  }
  if (last) {
    if (L === 1) q.splice(Math.floor(q.length * 0.6), 0, 'brute', 'brute');
    else g.bossDue = true;
  }
  const nDirs = Math.min(3, 1 + Math.floor((L + w) / 3));
  const fronts = [5, 6, 7].sort(() => Math.random() - 0.5);
  g.dirs = fronts.slice(0, nDirs);
  g.spawnQueue = q;
  g.spawnGap = Math.max(0.04, (0.75 - 0.04 * L - 0.05 * w) / 3.4);
  g.spawnT = 0.5;
  g.banner = { text: last ? 'FINAL WAVE' : 'WAVE ' + w, sub: (last && L > 1 ? 'Boss incoming! ' : '') + 'From the ' + g.dirs.map(d => DIR_NAMES[d]).join(' & '), t: 2.6 };
  sfx('wave');
}

const ZT = {
  walker: { hp: 3, sp: [30, 42], dps: 4, coin: 3, r: 16, sc: 1.2, dmgBase: 1 },
  runner: { hp: 2, sp: [68, 88], dps: 4, coin: 4, r: 15, sc: 1.15, dmgBase: 1 },
  brute: { hp: 16, sp: [22, 28], dps: 14, coin: 12, r: 25, sc: 1.8, dmgBase: 3 },
  spitter: { hp: 5, sp: [34, 42], dps: 7, coin: 7, r: 16, sc: 1.3, dmgBase: 1 },
  boss: { hp: 240, sp: [17, 19], dps: 60, coin: 90, r: 38, sc: 2.3, dmgBase: 10 },
};
const HORDE_SMALL = new Set(['walker', 'runner', 'spitter']);
function spawnZombie(type, dirIdx, at) {
  const t = ZT[type];
  const hp = t.hp * g.cfg.hpMul * (1 + 0.07 * Math.max(0, g.wave - 1));
  const fp = at || frontPoint(dirIdx);
  const z = {
    type, x: fp.x, y: fp.y,
    hp, max: hp, sp: rand(t.sp[0], t.sp[1]), r: t.r, sc: t.sc, dps: t.dps * (1 + 0.12 * (g.level - 1)),
    coin: t.coin, hitT: 0, wob: rand(0, 6.28), ang: 0, atk: null, atkS: null, dmgBase: t.dmgBase, stun: 0,
    ox: rand(-30, 30), oy: rand(-30, 30),
  };
  if (HORDE_SMALL.has(type)) { z.small = true; z.hp = z.max = hp / 4; z.dps /= 4; z.coin = t.coin / 4; z.sc = t.sc * 0.58; z.r = t.r * 0.65; }
  else if (type === 'brute') { z.sc = t.sc * 0.8; z.r = t.r * 0.85; }
  g.zombies.push(z);
  if (type === 'boss') g.boss = z;
  return z;
}

// ---------- movement / collision ----------
function fenceBetween(axis, x0, y0, x1, y1) {
  if (axis === 'x') {
    const c0 = cellOf(x0), c1 = cellOf(x1), cy = cellOf(y0);
    if (c0 === c1) return null;
    const f = g.fences.get(Math.max(c0, c1) + ',' + cy + ',W');
    return f && f.hp > 0 ? f : null;
  }
  const c0 = cellOf(y0), c1 = cellOf(y1), cx = cellOf(x0);
  if (c0 === c1) return null;
  const f = g.fences.get(cx + ',' + Math.max(c0, c1) + ',N');
  if (f && f.hp > 0) return f;
  if (Math.max(c0, c1) === WR && Math.min(c0, c1) === WR - 1 && g.lwall) { const w = g.lwall[clamp(cx, 0, COLS - 1)]; if (w && w.hp > 0) return w; }
  return null;
}
// buildings block zombies: stepping into a cell with one means attacking it
function structBlock(x0, y0, x1, y1) {
  const a = ck(cellOf(x0), cellOf(y0)), b = ck(cellOf(x1), cellOf(y1));
  if (a === b) return null;
  return g.structs.get(b) || null;
}
function moveZombie(z, dx, dy) {
  z.atk = null; z.atkS = null;
  const lx = Math.sign(dx) * z.r * 0.55, ly = Math.sign(dy) * z.r * 0.55;
  if (dx) {
    const f = fenceBetween('x', z.x + lx, z.y, z.x + dx + lx, z.y);
    const s = f ? null : structBlock(z.x + lx, z.y, z.x + dx + lx, z.y);
    if (f) z.atk = f; else if (s) z.atkS = s; else z.x += dx;
  }
  if (dy) {
    const f = fenceBetween('y', z.x, z.y + ly, z.x, z.y + dy + ly);
    const s = f ? null : structBlock(z.x, z.y + ly, z.x, z.y + dy + ly);
    if (f) z.atk = z.atk || f; else if (s) z.atkS = z.atkS || s; else z.y += dy;
  }
}

// ---------- combat ----------
function pickTarget(x, y, range, minRange = 0, toughest = false) {
  let best = null, bestScore = -Infinity;
  const r2 = range * range, m2 = minRange * minRange;
  for (const z of g.zombies) {
    if (z.hp <= 0) continue;
    const d2 = (z.x - x) ** 2 + (z.y - y) ** 2;
    if (d2 > r2 || d2 < m2) continue;
    let score;
    if (toughest) score = z.hp;
    else score = -Math.sqrt(d2) + (inBase(z.x, z.y) ? 260 : 0) + (z.atk || z.atkS ? 80 : 0) + (z.type === 'boss' ? 40 : 0);
    if (score > bestScore) { bestScore = score; best = z; }
  }
  if (!best && g.nests) for (const n of g.nests) { const d2 = (n.x - x) ** 2 + (n.y - y) ** 2; if (d2 <= (range + n.r) ** 2 && d2 >= m2) { best = n; break; } }
  return best;
}
function fire(src, target, dmg, color, spread = 0.05, muzzle = 26, ox = 0) {
  const bx = src.mz ? src.mz.x : src.x, by = src.mz ? src.mz.y : src.y;
  const ang = Math.atan2(target.y - by, target.x - bx) + rand(-spread, spread);
  src.ang = ang;
  if (src.fireT !== undefined) src.fireT = 0.33;
  const px = Math.cos(ang + Math.PI / 2) * ox, py = Math.sin(ang + Math.PI / 2) * ox;
  const mx = src.mz ? bx + px : src.x + Math.cos(ang) * muzzle + px, my = src.mz ? by + py : src.y + Math.sin(ang) * muzzle + py;
  g.bullets.push({ x: mx, y: my, px: mx, py: my, vx: Math.cos(ang) * 900, vy: Math.sin(ang) * 900, dmg, life: 0.6, color, src: src.statSrc || src });
  src.flash = 0.05; if (src.shots !== undefined) src.shots++;
  sfx('shot');
}
function lob(src, tx, ty, dur, dmg, r, kind, opts = {}) {
  const ox0 = src.mz ? src.mz.x : src.x, oy0 = src.mz ? src.mz.y : src.y;
  if (src.fireT !== undefined) src.fireT = 0.33;
  g.lobs.push({ x: ox0, y: oy0, sx: ox0, sy: oy0, tx, ty, t: 0, dur, dmg, r, kind, src: src.statSrc || src, arc: opts.arc ?? 30, crater: !!opts.crater, fire: opts.fire || 0 });
  if (src.shots !== undefined) src.shots++;
}
function homing(src, target, dmg, r, small) {
  const a = Math.atan2(target.y - src.y, target.x - src.x) + rand(-0.6, 0.6);
  if (src.fireT !== undefined) src.fireT = 0.33;
  g.missiles.push({ x: src.mz ? src.mz.x : src.x, y: src.mz ? src.mz.y : src.y, ang: a, sp: small ? 260 : 220, target, dmg, r, src, life: 3.2, trailT: 0, small });
  if (src.shots !== undefined) src.shots++;
  sfx('missile');
}
function dmgNum(x, y, v, crit) {
  if (g.dmgNums.length > 70 && !crit) return;
  const n = Math.max(1, Math.round(v * 10));
  g.dmgNums.push({ x: x + rand(-8, 8), y: y - 20, n, t: 0, big: n >= 50 || crit, crit });
}
function hurt(z, dmg, src) {
  if (z.hp <= 0) return;
  // critical hit: one shot in eight from the hero and soldiers does double damage
  const crit = !z.nest && (src === g.hero || (src && src.spr)) && Math.random() < 0.125 + (src === g.hero ? g.perk.crit : 0);
  if (crit) dmg *= 2;
  if (!z.nest && (crit || !z.small || Math.random() < 0.5)) dmgNum(z.x, z.y - 10 * z.sc, Math.min(z.hp, dmg), crit);
  const d = Math.min(z.hp, dmg);
  z.hp -= dmg; z.hitT = 0.07;
  if (src && src.dmgDone !== undefined) src.dmgDone += d;
  if (z.nest) { if (z.hp <= 0) nestDestroyed(z); return; }
  if (z.hp <= 0) kill(z);
}
function spawnCoinFx(wx, wy, delay = 0) { g.coinsFx.push({ wx, wy, t: -delay }); }
// scrap dropped by zombies; carry it to the HQ to turn it into coins
const SCRAP_VALUE = () => 2 + Math.floor(g.level / 2);
const heroCap = () => 40 + 10 * Math.max(0, g.power - 1);
// kills spill gold coins on the floor; walk near them to scoop them onto your back
function dropScrap(z, extra = 0) {
  const n = extra + (z.type === 'boss' ? 10 : z.type === 'brute' ? 3 : Math.random() < 0.35 ? 1 : 0);
  const spread = n > 1 ? 18 + 4 * Math.min(n, 12) : 10;
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, d = Math.random() * spread; g.scrap.push({ x: z.x + Math.cos(a) * d, y: z.y + Math.sin(a) * d * 0.7, sx: z.x, sy: z.y, t: 0, kind: 3 }); }
  if (g.scrap.length > 220) { const old = g.scrap.splice(0, g.scrap.length - 220); g.coins += old.length * SCRAP_VALUE(); }
}
function deliverScrap(n, x, y, who) {
  const c = n * SCRAP_VALUE(); g.coins += c; g.earned += c;
  floatText(x, y - 50, '🪙 +' + c + ' banked', '#ffcc33'); sfx('coin');
  for (let i = 0; i < Math.min(n, 8); i++) spawnCoinFx((HQX + 0.5) * CELL + rand(-20, 20), (HQY + 0.5) * CELL + rand(-20, 20), i * 0.05);
}
function updateScrap(dt) {
  const h = g.hero, hq = { x: (HQX + 0.5) * CELL, y: (HQY + 0.5) * CELL };
  for (const sc of g.scrap) sc.t += dt;
  if (!h.dead) {
    const cap = heroCap();
    for (const sc of g.scrap) {
      if (g.carry >= cap) break;
      if (sc.t < 0.4) continue;
      const dx = h.x - sc.x, dy = h.y - sc.y, d = Math.hypot(dx, dy);
      if (sc.mag || d < 120 * g.perk.magnet) { sc.mag = true; const st = Math.min(d, (500 + sc.t * 60) * dt); sc.x += dx / (d || 1) * st; sc.y += dy / (d || 1) * st; sc.sx = sc.x; sc.sy = sc.y; }
      if (d < 24) { sc.gone = true; g.carry++; if (Math.random() < 0.4) sfx('coin'); }
    }
    g.padRefT = (g.padRefT || 0) - dt; if (g.padRefT <= 0) { refreshPads(); g.padRefT = 0.4; }
    updatePad(dt);
    if (g.carry > 0 && Math.hypot(h.x - hq.x, h.y - hq.y) < 120) { g.deliverT = (g.deliverT || 0) - dt; if (g.deliverT <= 0) { const n = g.carry; g.carry = 0; deliverScrap(n, h.x, h.y); g.deliverT = 0.5; } }
  }
  g.scrap = g.scrap.filter(sc => !sc.gone && sc.t < 60);
  for (const f of g.flyCoins) f.t += dt * 2.6;
  if (g.flyCoins.length) g.flyCoins = g.flyCoins.filter(f => f.t < 1);
}
// stand on a + tile outside the base and your coins pour into it until it is built
// like the ads, only a few build spots are offered at a time: the frontier tiles nearest the hero
function refreshPads() {
  const h = g.hero, list = [], seen = new Set();
  for (const k of g.owned) {
    const [cx, cy] = k.split(',').map(Number);
    for (const [dx, dy] of DIRS) { const nx = cx + dx, ny = cy + dy, nk = ck(nx, ny); if (seen.has(nk) || !isFrontier(nx, ny)) continue; seen.add(nk); list.push([Math.hypot((nx + 0.5) * CELL - h.x, (ny + 0.5) * CELL - h.y) - (g.padPaid.has(nk) ? 400 : 0), nk]); }
  }
  list.sort((a, b) => a[0] - b[0]);
  g.livePads = new Set(list.slice(0, 3).map(e => e[1]));
}
function padAt(cx, cy) {
  if (isFrontier(cx, cy) && (!g.livePads || g.livePads.has(ck(cx, cy)))) return { cost: expandCost(), kind: 'tile' };
  if (isSocket(cx, cy) && g.stage !== 'land') {
    const st = g.structs.get(ck(cx, cy));
    if (!st) return { cost: DEF.gun.cost, kind: 'tower' };
    if (st.lvl < MAX_LVL) return { cost: upgradeCost(st), kind: 'up', st };
  }
  return null;
}
function updatePad(dt) {
  const h = g.hero, cx = cellOf(h.x), cy = cellOf(h.y), key = ck(cx, cy), pad = padAt(cx, cy);
  if (g.stage === 'land' || !pad) { g.padT = 0; g.padKey = ''; return; }
  if (g.padKey !== key) { g.padKey = key; g.padT = 0; }
  g.padT += dt;
  if (g.padT < 0.3) return;
  const px = (cx + 0.5) * CELL, py = (cy + 0.5) * CELL;
  if (blightAt(px, py) > 1.5 || g.zombies.some(z => cellOf(z.x) === cx && cellOf(z.y) === cy)) return;
  const cost = pad.cost, pv = SCRAP_VALUE();
  let paid = g.padPaid.get(key) || 0, want = Math.min(cost - paid, cost * 1.4 * dt);
  while (want > 0.001) {
    if (g.padBank <= 0) {
      if (g.carry > 0) { g.carry--; g.padBank += pv; g.earned += pv; g.flyCoins.push({ x0: h.x, y0: h.y - 40, x1: px, y1: py, t: 0 }); }
      else if (g.coins >= 1) { const t = Math.min(g.coins, Math.ceil(want)); g.coins -= t; g.padBank += t; if (Math.random() < 0.5) g.flyCoins.push({ x0: h.x, y0: h.y - 30, x1: px, y1: py, t: 0 }); }
      else break;
    }
    const t = Math.min(want, g.padBank); g.padBank -= t; paid += t; want -= t;
  }
  if (Math.random() < 0.3) sfx('coin');
  if (paid >= cost - 0.001) {
    if (g.padBank > 0) { g.coins += g.padBank; g.padBank = 0; }
    g.padPaid.delete(key); g.padT = -0.6;
    if (pad.kind === 'tile') { claimTile(cx, cy, px, py); floatText(px, py - 30, 'EXPANDED!', '#4cd964'); }
    else if (pad.kind === 'tower') { const st = placeStruct('gun', cx, cy, true); if (st) { st.invested = cost; st.popT = 0.4; } }
    else { g.coins += cost; upgrade(pad.st); }
  }
  else g.padPaid.set(key, paid);
}
// ---------- weapon crates: picked up by the hero, then launched into a slot on the base edge ----------
const CRATE_TYPES = () => ['gun', 'gun', 'tesla', 'laser', 'cannon', 'missile', 'sniper'].slice(0, 3 + Math.min(4, g.level));
function dropCrate(x, y, type) {
  const list = CRATE_TYPES();
  g.crates.push({ x, y, sx: x, sy: y, t: 0, type: type || list[Math.floor(Math.random() * list.length)] });
  say('cmd', 'A weapon box! Grab it and it will drop a free tower into the wall.', 'crate');
  floatText(x, y - 40, '⚡ WEAPON!', '#7fe8ff');
}
function crateSlot(fromX, fromY) {
  // an empty base tile on the edge (next to open ground), closest to the fighting
  const taken = new Set(g.flyCrates.map(f => ck(f.cx, f.cy)));
  let tx = fromX, ty = fromY, bd = Infinity;
  for (const z of g.zombies) { const d = Math.hypot(z.x - fromX, z.y - fromY); if (d < bd) { bd = d; tx = z.x; ty = z.y; } }
  let best = null; bd = Infinity;
  for (const cx of SOCKETS) {
    const k = ck(cx, WR); if (g.structs.has(k) || taken.has(k)) continue;
    const d = Math.abs((cx + 0.5) * CELL - tx); if (d < bd) { bd = d; best = [cx, WR]; }
  }
  if (best) return best;
  for (const k of g.owned) {
    if (g.structs.has(k) || taken.has(k)) continue;
    const [cx, cy] = k.split(',').map(Number);
    if (cx === HQX && cy === HQY) continue;
    if (!DIRS.some(([dx, dy]) => !g.owned.has(ck(cx + dx, cy + dy)))) continue;
    const d = Math.hypot((cx + 0.5) * CELL - tx, (cy + 0.5) * CELL - ty);
    if (d < bd) { bd = d; best = [cx, cy]; }
  }
  if (!best) for (const k of g.owned) { if (g.structs.has(k) || taken.has(k)) continue; const [cx, cy] = k.split(',').map(Number); if (cx === HQX && cy === HQY) continue; best = [cx, cy]; break; }
  return best;
}
function updateCrates(dt) {
  const h = g.hero;
  for (const c of g.crates) {
    c.t += dt;
    if (h.dead || c.t < 0.5) continue;
    const dx = h.x - c.x, dy = h.y - c.y, d = Math.hypot(dx, dy);
    if (c.mag || d < 130) { c.mag = true; const st = Math.min(d, 420 * dt); c.x += dx / (d || 1) * st; c.y += dy / (d || 1) * st; c.sx = c.x; c.sy = c.y; }
    if (d < 26) { c.gone = true; g.headCrates.push({ type: c.type, t: 0 }); sfx('coin'); }
  }
  if (g.crates.length) g.crates = g.crates.filter(c => !c.gone && c.t < 90);
  for (const c of g.headCrates) {
    c.t += dt;
    if (c.t < 0.7 || h.dead) continue;
    const slot = crateSlot(h.x, h.y);
    if (!slot) continue;
    c.gone = true;
    g.flyCrates.push({ type: c.type, x0: h.x, y0: h.y - 70, cx: slot[0], cy: slot[1], x1: (slot[0] + 0.5) * CELL, y1: (slot[1] + 0.5) * CELL, t: 0 });
    sfx('missile');
  }
  if (g.headCrates.length) g.headCrates = g.headCrates.filter(c => !c.gone);
  for (const f of g.flyCrates) {
    f.t += dt / 0.75;
    if (f.t < 1) continue;
    f.gone = true;
    const s = g.structs.has(ck(f.cx, f.cy)) ? null : placeStruct(f.type, f.cx, f.cy, true, true);
    if (s) {
      s.popT = 0.4; goldPillar(s.x, s.y); g.shake = Math.max(g.shake, 6); sfx('build');
      floatText(s.x, s.y - 40, DEF[f.type].name + '!', '#7fe8ff');
      for (let i = 0; i < 8; i++) g.fx.push({ k: 'smoke', dust: true, x: s.x + rand(-30, 30), y: s.y + rand(0, 25), vx: rand(-60, 60), vy: rand(-20, 10), life: rand(0.5, 0.9), s: rand(0.4, 0.7) });
    } else g.headCrates.push({ type: f.type, t: 0.5 });
  }
  if (g.flyCrates.length) g.flyCrates = g.flyCrates.filter(f => !f.gone);
  for (const st of g.structs.values()) if (st.popT > 0) st.popT -= dt;
}
// a glowing blue weapon box
function drawCrate(x, y, type, sc = 1) {
  const pulse = 0.5 + 0.5 * Math.sin(g.time * 6);
  ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
  ctx.globalCompositeOperation = 'lighter';
  const gr = ctx.createRadialGradient(0, -12, 2, 0, -12, 34); gr.addColorStop(0, 'rgba(90,200,255,' + (0.5 + 0.3 * pulse) + ')'); gr.addColorStop(1, 'rgba(40,140,255,0)');
  ctx.fillStyle = gr; ctx.fillRect(-36, -48, 72, 72);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#1c4f9a'; rr(ctx, -14, -24, 28, 24, 4); ctx.fill();
  ctx.fillStyle = '#2f7fe0'; rr(ctx, -14, -28, 28, 10, 4); ctx.fill();
  ctx.strokeStyle = '#bfe9ff'; ctx.lineWidth = 1.5; rr(ctx, -14, -28, 28, 28, 4); ctx.stroke();
  ctx.fillStyle = '#e8fbff'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center'; ctx.fillText('⚡', 0, -6);
  ctx.restore();
}
// ---------- level-up cards: kills fill the XP bar, then you pick one of three upgrades ----------
const xpNeed = () => 15 + 10 * g.xpLvl;
const CARDS = [
  { id: 'dmg', icon: '💥', name: 'Firepower', desc: 'Hero damage +25%', apply: () => { g.perk.dmg *= 1.25; } },
  { id: 'rate', icon: '⚡', name: 'Rapid Fire', desc: 'Hero fire rate +20%', apply: () => { g.perk.rate *= 1.2; } },
  { id: 'multi', icon: '🔱', name: 'Multishot', desc: '+1 extra bullet per shot', ok: () => g.perk.multi < 4, apply: () => { g.perk.multi++; } },
  { id: 'range', icon: '🎯', name: 'Long Range', desc: 'Hero range +15%', ok: () => g.perk.range < 1.8, apply: () => { g.perk.range *= 1.15; } },
  { id: 'speed', icon: '👟', name: 'Swift Boots', desc: 'Move 15% faster', ok: () => g.perk.speed < 1.7, apply: () => { g.perk.speed *= 1.15; } },
  { id: 'magnet', icon: '🧲', name: 'Magnet', desc: 'Pull coins from 60% further', ok: () => g.perk.magnet < 3, apply: () => { g.perk.magnet *= 1.6; } },
  { id: 'crit', icon: '🔥', name: 'Critical Eye', desc: '+10% critical hit chance', ok: () => g.perk.crit < 0.5, apply: () => { g.perk.crit += 0.1; } },
  { id: 'hp', icon: '❤️', name: 'Vitality', desc: 'Max health +30%, full heal', apply: () => { g.hero.max *= 1.3; g.hero.hp = g.hero.max; } },
  { id: 'coin', icon: '🪙', name: 'Bounty', desc: 'Zombies drop 25% more coins', apply: () => { g.perk.coin *= 1.25; } },
  { id: 'soldier', icon: '🪖', name: 'Reinforcement', desc: 'A free soldier joins you', ok: () => g.soldiers.length < maxSoldiers(), apply: () => { g.soldiers.push(newSoldier(g.soldiers.length, g.hero.x, g.hero.y)); } },
  { id: 'crate', icon: '📦', name: 'Weapon Drop', desc: 'A free tower lands in your wall', apply: () => { dropCrate(g.hero.x + 30, g.hero.y + 10); } },
  { id: 'wall', icon: '🧱', name: 'Wall Patch', desc: 'Repair every wall to full', ok: () => fenceMissing() > 20, apply: () => { for (const f of g.fences.values()) f.hp = f.max; for (const f of g.lwall || []) f.hp = f.max; } },
];
function gainXp(n) {
  g.xp += n;
  while (g.xp >= xpNeed()) { g.xp -= xpNeed(); g.xpLvl++; g.cardQueue++; }
  if (g.cardQueue && !g.cardPick && state === 'play') offerCards();
}
function offerCards() {
  g.cardQueue--;
  const pool = CARDS.filter(c => !c.ok || c.ok()).sort(() => Math.random() - 0.5).slice(0, 3);
  g.cardPick = { cards: pool, t: 0 };
  g.joy = null; sfx('win'); buzz([40, 30, 40]);
  goldPillar(g.hero.x, g.hero.y);
  if (TEST && !window.__cards) pickCard(0);
}
function pickCard(i) {
  const c = g.cardPick && g.cardPick.cards[i]; if (!c) return;
  c.apply(); g.cardPick = null; sfx('buy');
  floatText(g.hero.x, g.hero.y - 60, c.icon + ' ' + c.name, '#ffd23a');
  if (g.cardQueue > 0) offerCards();
}
const cardRect = i => { const cw = Math.min(W - 40, 380), ch = 92; return { x: (W - cw) / 2, y: H * 0.3 + i * (ch + 14), w: cw, h: ch }; };
function drawCards() {
  const cp = g.cardPick; if (!cp) return;
  cp.t = Math.min(1, cp.t + 1 / 30);
  ctx.fillStyle = 'rgba(5,8,14,' + 0.72 * cp.t + ')'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd23a'; ctx.font = '900 34px system-ui'; ctx.fillText('LEVEL UP!', W / 2, H * 0.3 - 54);
  ctx.fillStyle = '#dfe6ec'; ctx.font = '15px system-ui'; ctx.fillText('Hero level ' + (g.xpLvl + 1) + ' · pick one upgrade', W / 2, H * 0.3 - 26);
  cp.cards.forEach((c, i) => {
    const r = cardRect(i), k = Math.min(1, Math.max(0, cp.t * 3 - i * 0.4)), ox = (1 - k) * W;
    ctx.save(); ctx.translate(ox, 0);
    roundRect(r.x, r.y, r.w, r.h, 16); const gr = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h); gr.addColorStop(0, '#2b3a55'); gr.addColorStop(1, '#162033'); ctx.fillStyle = gr; ctx.fill();
    ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.font = '44px system-ui'; ctx.textAlign = 'center'; ctx.fillText(c.icon, r.x + 50, r.y + 62);
    ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui'; ctx.fillText(c.name, r.x + 96, r.y + 38);
    ctx.fillStyle = '#b8c4d0'; ctx.font = '15px system-ui'; ctx.fillText(c.desc, r.x + 96, r.y + 64);
    ctx.restore();
  });
}
// ---------- survivors to rescue: stand on their green pad and they join your squad ----------
function updateRescues(dt) {
  const h = g.hero;
  for (const r of g.rescues) {
    if (h.dead || Math.hypot(h.x - r.x, h.y - r.y) > 46) { r.t = Math.max(0, r.t - dt); continue; }
    r.t += dt;
    if (r.t < 1) continue;
    r.done = true;
    let joined = 0;
    for (let i = 0; i < r.n; i++) {
      if (g.soldiers.length < maxSoldiers()) { const sd = newSoldier(g.soldiers.length, r.x + i * 20 - 10, r.y); g.soldiers.push(sd); joined++; }
      else { g.coins += 40; g.earned += 40; }
    }
    goldPillar(r.x, r.y); sfx('win');
    floatText(r.x, r.y - 50, joined ? '+' + joined + ' survivor' + (joined > 1 ? 's' : '') + ' joined!' : 'Squad full: +' + 40 * r.n + ' coins', '#7dffb0');
    if (joined) say('survivor', 'Thanks for the rescue! We\'ll fight with you.');
  }
  if (g.rescues.some(r => r.done)) g.rescues = g.rescues.filter(r => !r.done);
}
// ---------- story lines from the commander, shown in a box at the bottom ----------
const SPEAKERS = { cmd: { name: 'Commander Vega', spr: 'soldier1', col: '#3fd0ff' }, survivor: { name: 'Survivor', spr: 'soldier2', col: '#7dffb0' } };
function say(who, text, key) {
  if (key) { if (g.said[key]) return; g.said[key] = true; }
  if (g.say && g.say.text === text) return;
  g.sayQ.push({ who, text });
  if (!g.say) g.say = Object.assign(g.sayQ.shift(), { t: 0 });
}
function updateSay(dt) {
  if (!g.say) return;
  g.say.t += dt;
  if (g.say.t > 1.2 + g.say.text.length * 0.045) g.say = g.sayQ.length ? Object.assign(g.sayQ.shift(), { t: 0 }) : null;
}
function drawSay() {
  const s = g.say; if (!s) return;
  const sp = SPEAKERS[s.who], bw = W - 24, bh = 74, bx = 12, by = H - BAR_H - bh - 10;
  const shown = s.text.slice(0, Math.floor(s.t * 45)), a = Math.min(1, s.t * 5);
  ctx.globalAlpha = a;
  roundRect(bx, by, bw, bh, 12); ctx.fillStyle = 'rgba(10,14,22,0.88)'; ctx.fill(); ctx.strokeStyle = sp.col; ctx.lineWidth = 2; ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.arc(bx + 40, by + bh / 2, 30, 0, 6.283); ctx.fillStyle = '#1c2a3a'; ctx.fill(); ctx.clip();
  drawChar(sp.spr, bx + 40, by + bh / 2 + 52, 64, 0, Math.PI / 4, false); ctx.restore();
  ctx.beginPath(); ctx.arc(bx + 40, by + bh / 2, 30, 0, 6.283); ctx.strokeStyle = sp.col; ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = sp.col; ctx.font = 'bold 13px system-ui'; ctx.fillText(sp.name, bx + 80, by + 22);
  ctx.fillStyle = '#fff'; ctx.font = '14px system-ui';
  const words = shown.split(' '); let line = '', ly = by + 42;
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > bw - 96) { ctx.fillText(line, bx + 80, ly); line = w; ly += 18; } else line = t; }
  ctx.fillText(line, bx + 80, ly);
  ctx.globalAlpha = 1;
}
// night levels: darkness with pools of light around the hero, towers, the HQ and explosions
let nightCanvas = null;
function drawNight() {
  if (!g.night) return;
  if (!nightCanvas || nightCanvas.width !== W || nightCanvas.height !== H) { nightCanvas = document.createElement('canvas'); nightCanvas.width = W; nightCanvas.height = H; }
  const n = nightCanvas.getContext('2d');
  n.globalCompositeOperation = 'source-over'; n.clearRect(0, 0, W, H);
  n.fillStyle = 'rgba(8,16,40,0.72)'; n.fillRect(0, 0, W, H);
  n.globalCompositeOperation = 'destination-out';
  const light = (wx, wy, r, k = 1) => { const p = worldToScreen(wx, wy), R = r * ZOOM; if (p.x < -R || p.x > W + R || p.y < -R || p.y > H + R) return; const gr = n.createRadialGradient(p.x, p.y, R * 0.15, p.x, p.y, R); gr.addColorStop(0, 'rgba(0,0,0,' + k + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)'); n.fillStyle = gr; n.fillRect(p.x - R, p.y - R, R * 2, R * 2); };
  if (!g.hero.dead) light(g.hero.x, g.hero.y, 260);
  light((HQX + 0.5) * CELL, (HQY + 0.5) * CELL, 300);
  for (const st of g.structs.values()) light(st.x, st.y, 150, 0.8);
  for (const cx of SOCKETS) light((cx + 0.5) * CELL, WR * CELL, 120, 0.7);
  for (const f of g.fx) if (f.k === 'boom' || f.k === 'pillar') light(f.x, f.y, f.k === 'pillar' ? 220 : (f.r || 90) * 2.2, 0.9);
  for (const r of g.rescues) light(r.x, r.y, 110, 0.8);
  ctx.drawImage(nightCanvas, 0, 0);
}
function kill(z) {
  g.kills++;
  if (!z.nest) { g.corpses.push({ x: z.x, y: z.y, t: 0, flip: Math.cos(z.ang) > 0, sc: z.sc, boss: z.type === 'boss' }); if (g.corpses.length > 40) g.corpses.shift(); }
  g.coinFrac = (g.coinFrac || 0) + z.coin * (1 + 0.1 * (g.level - 1)) * g.perk.coin;
  const pv = SCRAP_VALUE(), np = Math.floor(g.coinFrac / pv); g.coinFrac -= np * pv;
  g.decals.push({ x: z.x, y: z.y, a: rand(0, 6.28), s: z.sc * rand(0.6, 0.9), img: z.type === 'brute' || z.type === 'spitter' ? 'green' : (Math.random() < 0.5 ? 'blood' : 'blood2'), life: 12 });
  if (g.decals.length > 110) g.decals.shift();
  for (let i = 0; i < 6; i++) g.fx.push({ k: 'p', x: z.x, y: z.y, vx: rand(-120, 120), vy: rand(-120, 120), life: rand(0.2, 0.45), c: '#8b1010', s: rand(2, 4) });
  dropScrap(z, np);
  g.crateKills += z.small ? 1 : z.type === 'boss' ? 200 : 4;
  if (!z.nest) gainXp(z.small ? 1 : z.type === 'boss' ? 30 : 3);
  if (!z.nest && (g.crateKills >= 70 || (z.type === 'brute' && Math.random() < 0.15))) { g.crateKills = 0; dropCrate(z.x, z.y); }
  const r = z.small ? 0.03 + Math.random() * 3.97 : Math.random();
  if (r < 0.03) dropPickup('health', z.x, z.y);
  else if (r < 0.05) dropPickup('ammo', z.x, z.y);
  else if (r < 0.07) dropPickup('power', z.x, z.y);
  if (z === g.boss) { g.boss = null; g.shake = 14; explode(z.x, z.y, 0, 90, null, { visual: true, crater: true }); }
  sfx('die');
}
function explode(x, y, dmg, r, src, o = {}) {
  g.fx.push({ k: 'boom', x, y, t: 0, r: r || 90, big: (r || 90) > 150 });
  for (let i = 0; i < 10; i++) g.fx.push({ k: 'p', x, y, vx: rand(-260, 260), vy: rand(-260, 260), life: rand(0.25, 0.6), c: Math.random() < 0.5 ? '#ffb030' : '#ff5a1a', s: rand(2, 5) });
  for (let i = 0; i < 3; i++) g.fx.push({ k: 'smoke', x: x + rand(-r / 3, r / 3), y: y + rand(-r / 3, r / 3), vx: rand(-15, 15), vy: rand(-25, -5), life: rand(0.8, 1.4), s: rand(0.5, 0.9) * Math.max(0.6, r / 80) });
  if (o.crater || r >= 80) g.decals.push({ x, y, a: 0, s: Math.min(2.5, r / 90), img: 'crater', life: 20 });
  if (o.fire) g.fires.push({ x, y, r: r * 0.55, t: o.fire, dps: dmg * 0.12, src });
  g.shake = Math.max(g.shake, o.visual ? 10 : Math.min(14, 3 + r / 20));
  sfx(r > 200 ? 'bigboom' : 'boom');
  if (o.visual) return;
  cleanBlight(x, y, r, 1.5 + dmg * 0.25);
  for (const z of g.zombies) {
    const d2 = (z.x - x) ** 2 + (z.y - y) ** 2;
    if (d2 < (r + z.r) ** 2) hurt(z, dmg * (1 - 0.5 * Math.sqrt(d2) / (r + z.r)), src);
  }
  for (const n of g.nests || []) { const d2 = (n.x - x) ** 2 + (n.y - y) ** 2; if (d2 < (r + n.r) ** 2) hurt(n, dmg * 0.6, src); }
}
function floatText(x, y, text, color) { g.texts.push({ x, y, text, color, t: 0 }); }
function dropPickup(type, x, y, v) { g.pickups.push({ type, x: x + rand(-8, 8), y: y + rand(-8, 8), t: 0, v: v || 0 }); }

// ---------- towers & buildings ----------
function updateStruct(s, dt) {
  const d = DEF[s.type], m = lv(s);
  s.cd -= dt * coreBoost(s.x, s.y); s.flash -= dt; s.recoil = Math.max(0, (s.recoil || 0) - dt * 4); s.glow = Math.max(0, (s.glow || 0) - dt); s.fireT = Math.max(0, s.fireT - dt);
  s.hitT = (s.hitT || 0) - dt;
  if (d.regen && s.lvl >= 2) s.hp = Math.min(s.max, s.hp + d.regen * (s.lvl - 1) * dt);
  if (s.type === 'core') {
    s.acc = (s.acc || 0) + dt;
    if (s.acc >= 6) { s.acc = 0; const c = d.income * s.lvl; g.coins += c; g.earned += c; s.dmgDone += c; spawnCoinFx(s.x, s.y); floatText(s.x, s.y - 30, '+' + c, '#ffcc33'); }
    return;
  }
  if (s.type === 'bunker') {
    const crew = g.soldiers.filter(sd => sd.inside && sd.bunker === s);
    s.crew = crew.length;
    if (!crew.length) return;
    const ss = soldierStats(), range = ss.range + 90;
    const t = pickTarget(s.x, s.y, range);
    if (!t) return;
    const lk = LOOK.bunker;
    if (Math.abs(t.x - s.x) > 8) s.flip = lookFlip(lk, t.x - s.x);
    s.mz = muzzleAt(lk.k, s.x, structFoot(s), lk.w, s.flip);
    if (s.cd <= 0) { fire(s, t, ss.dmg * 1.25 * (1 + 0.15 * (s.lvl - 1)), '#ffe27a', 0.08, 30, rand(-12, 12)); s.cd = 1 / (ss.rate * crew.length); }
    return;
  }
  if (!d.range) return;
  const range = d.range * m.range * radarBonus(s.x, s.y);
  const t = pickTarget(s.x, s.y, range, d.minRange || 0, s.type === 'sniper');
  s.beam = null;
  if (isGatling(s)) s.spin = t ? Math.min(1, (s.spin || 0) + dt * 0.7) : Math.max(0, (s.spin || 0) - dt * 0.8);
  s.spinA = (s.spinA || 0) + dt * (2 + (s.spin || 0) * 30);
  if (s.type === 'cleanser') return;
  if (!t) { shootBlight(s, dt, range); return; }
  s.ang = lerpAngle(s.ang, Math.atan2(t.y - s.y, t.x - s.x), dt * 12);
  if (s.type === 'gun') s.mz = gunMuzzle(s);
  else {
    const lk = lookOf(s);
    if (Math.abs(t.x - s.x) > 8) s.flip = lookFlip(lk, t.x - s.x);
    s.mz = muzzleAt(lk.k, s.x, structFoot(s), lk.w, s.flip);
  }
  const dmg = d.dmg * m.dmg;
  switch (s.type) {
    case 'gun':
      if (s.lvl === 1) { if (s.cd <= 0) { fire(s, t, dmg, '#9dffb0', 0.06, 24); s.cd = 1 / d.rate; } break; }
      { // level 2+: it has become a Gatling Tower
        const gd = 0.6 * Math.pow(1.15, g.power) * (s.lvl >= 3 ? 1.35 : 1);
        if (s.cd <= 0 && s.spin > 0.15) { fire(s, t, gd, '#ffd27a', 0.09, 30, rand(-4, 4)); s.cd = 1 / (3 + DEF.gatling.rate * s.spin); }
        if (s.lvl >= 3) { s.rcd -= dt; if (s.rcd <= 0) { lob(s, t.x, t.y, 0.6, 5 * m.dmg, 60, 'rocket'); s.rcd = 0.9; } }
      }
      break;
    case 'gatling':
      if (s.cd <= 0 && s.spin > 0.15) { fire(s, t, dmg, '#ffd27a', 0.09, 30, rand(-4, 4)); s.cd = 1 / (3 + d.rate * s.spin); }
      break;
    case 'missile': if (s.cd <= 0) { homing(s, t, dmg, d.splash, false); s.cd = 1 / (d.rate * (1 + 0.15 * (s.lvl - 1))); s.recoil = 1; } break;
    case 'laser':
      s.beam = t; hurt(t, dmg * dt * coreBoost(s.x, s.y), s); s.shots += dt; sfx('laser');
      if (Math.random() < dt * 20) g.fx.push({ k: 'p', x: t.x, y: t.y, vx: rand(-60, 60), vy: rand(-60, 60), life: 0.2, c: '#9fe8ff', s: 3 });
      break;
    case 'tesla': {
      if (s.cd > 0) break;
      const hit = new Set([t]); const pts = [[s.mz.x, s.mz.y], [t.x, t.y]]; s.fireT = 0.33;
      hurt(t, dmg, s);
      let cur = t;
      for (let i = 0; i < d.chain + s.lvl - 1; i++) {
        let nx = null, nd = 140;
        for (const z of g.zombies) { if (hit.has(z) || z.hp <= 0) continue; const dd = Math.hypot(z.x - cur.x, z.y - cur.y); if (dd < nd) { nd = dd; nx = z; } }
        if (!nx) break;
        hit.add(nx); hurt(nx, dmg * 0.85, s); pts.push([nx.x, nx.y]); cur = nx;
      }
      g.bolts.push({ pts, t: 0.2 }); s.flash = 0.15; s.shots++; s.cd = 1 / d.rate; sfx('zap');
      break;
    }
    case 'cannon':
      if (s.cd <= 0) { lob(s, t.x, t.y, Math.hypot(t.x - s.x, t.y - s.y) / 750, dmg, d.splash, 'shell', { arc: 12 }); s.cd = 1 / d.rate; s.recoil = 1; s.flash = 0.06; sfx('boom'); }
      break;
    case 'mortar':
      if (s.cd <= 0) { lob(s, t.x, t.y, 1.3, dmg, d.splash, 'mortar', { arc: 160, crater: true }); s.cd = 1 / d.rate; s.recoil = 1; g.fx.push({ k: 'smoke', x: s.x, y: s.y - 10, vx: 0, vy: -30, life: 0.9, s: 0.5 }); sfx('boom'); }
      break;
    case 'sniper':
      if (s.cd <= 0) {
        hurt(t, dmg, s); s.shots++;
        s.fireT = 0.33; g.tracers.push({ x1: s.mz.x, y1: s.mz.y, x2: t.x, y2: t.y, t: 0.15, c: '255,240,180', w: 2 });
        s.cd = 1 / d.rate; s.flash = 0.08; s.recoil = 1; sfx('snipe');
      }
      break;
    case 'bunker':
      if (s.cd <= 0) { s.side = -(s.side || 1); fire(s, t, dmg, '#ffe27a', 0.07, 30, s.side * 14); s.cd = 1 / d.rate; }
      break;
  }
}
function destroyStruct(s) {
  g.structs.delete(ck(s.cx, s.cy));
  explode(s.x, s.y, 0, 70, null, { visual: true });
  g.decals.push({ x: s.x, y: s.y, a: rand(0, 6), s: 0.9, img: 'rubble', life: 30 });
  floatText(s.x, s.y - 30, DEF[s.type].name + ' destroyed!', '#ff6b6b'); buzz(60);
  g.alerts.push({ x: s.x, y: s.y, t: 3 });
}

// ---------- units ----------
// ---- Engineer: repairs the most damaged thing, rebuilds broken walls, upgrades walls between waves ----
const ENG_RESERVE = 60, ENG_DISCOUNT = 0.8, ENG_BUILD_TIME = 3;
const engRate = u => (30 + 15 * (u.lvl - 1)) * (hqLvl() >= 2 ? 1.5 : 1);
function fenceInner(f) {
  let ix = f.mx, iy = f.my;
  if (f.horiz) iy += inBase(f.mx, f.my - 20) ? -26 : 26; else ix += inBase(f.mx - 20, f.my) ? -26 : 26;
  return [ix, iy];
}
function engJobValid(j) {
  if (!j) return false;
  if (j.kind === 'repair') { const o = j.o; if (o.cx !== undefined && g.structs.get(ck(o.cx, o.cy)) !== o) return false; if (o.key && g.fences.get(o.key) !== o) return false; if (o.type && !o.cx && o.cx !== 0 && !g.units.includes(o)) return false; return o.hp < o.max - 0.5; }
  if (j.kind === 'upgrade') return g.fences.get(j.o.key) === j.o && j.o.tier < 3 && g.engAuto !== false;
  return false;
}
function engPickJob(u) {
  const claimed = new Set(g.units.filter(e => e !== u && e.type === 'engineer' && e.job).map(e => e.job.o));
  let best = null, bs = -Infinity;
  const consider = (o, x, y, extra) => {
    if (claimed.has(o) || !(o.hp < o.max - 0.5)) return;
    const sc = (1 - Math.max(0, o.hp) / o.max) * 200 + extra - Math.hypot(x - u.x, y - u.y) / 8;
    if (sc > bs) { bs = sc; best = { kind: 'repair', o, x, y }; }
  };
  for (const f of g.fences.values()) { const [x, y] = fenceInner(f); consider(f, x, y, f.hp <= 0 ? 120 : 0); }
  for (const st of g.structs.values()) consider(st, st.x, st.y + 34, 0);
  for (const o of g.units) if (o !== u && !DEF[o.type].fly && !o.temp) consider(o, o.x, o.y + 24, -10);
  if (best) return best;
  if (g.engAuto === false || g.phase !== 'break') return null;
  let up = null, ud = Infinity;
  for (const f of g.fences.values()) {
    if (f.tier >= 3 || claimed.has(f)) continue;
    const cost = Math.round(fenceUpCost(f) * ENG_DISCOUNT);
    if (g.coins < cost + ENG_RESERVE) continue;
    const [x, y] = fenceInner(f), d = Math.hypot(x - u.x, y - u.y) + f.tier * 400;
    if (d < ud) { ud = d; up = { kind: 'upgrade', o: f, x, y }; }
  }
  return up;
}
function updateEngineer(u, dt) {
  u.t += dt; u.hitT = (u.hitT || 0) - dt; u.jobT = (u.jobT || 0) - dt; u.working = false;
  if (!engJobValid(u.job) || u.jobT <= 0) { const keep = u.job && u.job.kind === 'upgrade' && engJobValid(u.job); if (!keep) { u.job = engPickJob(u); u.prog = 0; } u.jobT = 0.7; }
  let tx, ty;
  if (u.job) { tx = u.job.x; ty = u.job.y; if (u.job.kind === 'repair' && u.job.o.type && u.job.o.cx === undefined) { tx = u.job.o.x; ty = u.job.o.y + 24; } }
  else {
    const a = u.seed, hqx = (HQX + 0.5) * CELL, hqy = (HQY + 0.5) * CELL;
    tx = hqx + Math.cos(a) * 60; ty = hqy + CELL + Math.sin(a) * 30;
    u.carry = u.carry || 0;
    if (u.carry > 0 && Math.hypot(u.x - hqx, u.y - hqy) < 90) { deliverScrap(u.carry, u.x, u.y); u.carry = 0; }
    let best = null, bd = Infinity;
    if (u.carry < 8) {
      const reach = baseRadius() + 140;
      for (const sc of g.scrap) {
        if (sc.t < 0.4 || Math.hypot(sc.x - hqx, sc.y - hqy) > reach || g.zombies.some(z => Math.abs(z.x - sc.x) < 90 && Math.abs(z.y - sc.y) < 90)) continue;
        const d = Math.hypot(sc.x - u.x, sc.y - u.y); if (d < bd) { bd = d; best = sc; }
      }
    }
    if (best) { tx = best.x; ty = best.y; if (bd < 22) { best.gone = true; u.carry++; } }
    else if (u.carry > 0) { tx = hqx; ty = hqy + 50; }
  }
  const dx = tx - u.x, dy = ty - u.y, dist = Math.hypot(dx, dy);
  if (dist > 18) {
    const st = Math.min(dist, DEF.engineer.speed * (1 + 0.15 * (u.lvl - 1)) * dt * (inPond(u.x, u.y) ? 0.6 : 1));
    u.x += dx / dist * st; u.y += dy / dist * st; u.moving = true; u.ang = Math.atan2(dy, dx);
  } else {
    u.moving = false;
    if (!u.job) return;
    const o = u.job.o; u.working = true; u.ang = Math.atan2((o.my ?? o.y) - u.y, (o.mx ?? o.x) - u.x);
    if (Math.random() < dt * 12) g.fx.push({ k: 'p', x: (o.mx ?? o.x) + rand(-10, 10), y: (o.my ?? o.y) + rand(-14, 4), vx: rand(-90, 90), vy: rand(-120, -20), life: 0.3, c: Math.random() < 0.5 ? '#ffe27a' : '#9fe8ff', s: 2.5 });
    if (u.job.kind === 'repair') {
      const was = o.hp, add = Math.min(engRate(u) * dt * (o.key ? 1.4 : 1), o.max - o.hp);
      o.hp = Math.max(o.hp, 0) + add; u.dmgDone += add;
      if (was <= 0 && o.hp > 0 && o.key) floatText(o.mx, o.my - 24, 'Wall rebuilt', '#4cd964');
    } else {
      u.prog = (u.prog || 0) + dt * (1 + 0.5 * (u.lvl - 1));
      if (u.prog >= ENG_BUILD_TIME) {
        const cost = Math.round(fenceUpCost(o) * ENG_DISCOUNT);
        if (g.coins >= cost && upgradeFence(o)) { g.coins -= cost; sfx('build'); floatText(o.mx, o.my - 26, FENCE_TIERS[o.tier].name + ' −' + cost, '#3fd0ff'); u.built = (u.built || 0) + 1; }
        u.job = null; u.prog = 0; u.working = false;
      }
    }
  }
}
function updateUnit(u, dt) {
  if (u.type === 'engineer') return updateEngineer(u, dt);
  if (u.type === 'bus') return updateBus(u, dt);
  const d = DEF[u.type], m = lv(u);
  u.cd -= dt; u.flash -= dt; u.t += dt; u.recoil = Math.max(0, (u.recoil || 0) - dt * 4); u.hitT = (u.hitT || 0) - dt; u.fireT = Math.max(0, u.fireT - dt);
  if (u.life !== undefined) { u.life -= dt; if (u.life <= 0) { u.hp = 0; u.expired = true; return; } }
  const range = d.range * m.range;
  const t = pickTarget(u.x, u.y, range, d.minRange || 0);
  if (d.speed > 0) {
    let tx = u.hx, ty = u.hy;
    if (d.fly) { const a = u.t * 1.6 + u.seed; tx = u.hx + Math.cos(a) * 55; ty = u.hy + Math.sin(a) * 55; }
    const threat = pickTarget(u.hx, u.hy, d.fly ? 280 : 220);
    if (threat) {
      const dd = Math.hypot(threat.x - u.x, threat.y - u.y);
      if (dd > range * 0.6) { tx = threat.x; ty = threat.y; } else if (!d.fly) { tx = u.x; ty = u.y; }
      u.pt = null;
    } else if (!d.fly) {
      if (!u.pt || Math.hypot(u.pt.x - u.x, u.pt.y - u.y) < 8) {
        u.ptWait = (u.ptWait || 0) - dt;
        if (u.ptWait <= 0) { const a = Math.random() * 6.283, r = rand(40, 110); u.pt = { x: u.hx + Math.cos(a) * r, y: u.hy + Math.sin(a) * r * 0.7 }; if (!inBase(u.pt.x, u.pt.y)) u.pt = { x: u.hx, y: u.hy }; u.ptWait = rand(1.5, 3.5); }
      }
      if (u.pt) { tx = u.pt.x; ty = u.pt.y; }
    }
    const dx = tx - u.x, dy = ty - u.y, dist = Math.hypot(dx, dy);
    if (dist > 4) {
      const st = Math.min(dist, d.speed * dt * (inPond(u.x, u.y) && !d.fly ? 0.6 : 1) * (u.pt ? 0.45 : 1));
      u.x = clamp(u.x + dx / dist * st, 20, WW - 20); u.y = clamp(u.y + dy / dist * st, 20, WH - 20);
      u.body = lerpAngle(u.body, Math.atan2(dy, dx), dt * 5); u.moving = true; u.roll = (u.roll || 0) + st / 6;
      if (Math.abs(dx) > 2) u.flip = lookFlip(LOOK[u.type], dx);
      if (!d.fly && Math.random() < dt * 6) g.fx.push({ k: 'smoke', x: u.x - Math.cos(u.body) * 20, y: u.y - Math.sin(u.body) * 20, vx: 0, vy: -8, life: 0.6, s: 0.22 });
    } else u.moving = false;
  }
  if (u.salvo > 0) {
    u.salvoT -= dt;
    if (u.salvoT <= 0) { const tt = t || pickTarget(u.x, u.y, range * 1.2); if (tt) homing(u, tt, d.dmg * m.dmg, d.splash, true); u.salvo--; u.salvoT = 0.12; }
  }
  if (!t) return;
  u.ang = lerpAngle(u.ang, Math.atan2(t.y - u.y, t.x - u.x), dt * 10);
  if (Math.abs(t.x - u.x) > 8) u.flip = lookFlip(LOOK[u.type], t.x - u.x);
  u.mz = muzzleAt(LOOK[u.type].k, u.x, unitFoot(u), LOOK[u.type].w * (u.temp ? 0.75 : 1), u.flip);
  if (u.cd > 0) return;
  const dmg = d.dmg * m.dmg;
  switch (u.type) {
    case 'tank': lob(u, t.x, t.y, Math.hypot(t.x - u.x, t.y - u.y) / 700, dmg, d.splash, 'shell', { arc: 10 }); u.recoil = 1; u.flash = 0.07; u.cd = 1 / d.rate; sfx('boom'); break;
    case 'apc': fire(u, t, dmg, '#ffe27a', 0.07, 22); u.cd = 1 / d.rate; break;
    case 'mech': u.side = -u.side; fire(u, t, dmg, '#7fe8ff', 0.06, 26, u.side * 14); u.cd = 1 / d.rate; break;
    case 'artillery': lob(u, t.x, t.y, 1.4, dmg, d.splash, 'mortar', { arc: 170, crater: true }); u.recoil = 1; u.flash = 0.1; u.cd = 1 / d.rate; sfx('boom'); break;
    case 'rocket': u.salvo = d.salvo + (u.lvl - 1) * 2; u.salvoT = 0; u.cd = 1 / d.rate; break;
    case 'drone': fire(u, t, dmg, '#6fd8ff', 0.05, 14); u.cd = 1 / d.rate; break;
  }
}
function destroyUnit(u) {
  if (u.expired || u.sold) return;
  explode(u.x, u.y, 0, 60, null, { visual: true });
  if (!DEF[u.type].fly) g.decals.push({ x: u.x, y: u.y, a: rand(0, 6), s: 0.6, img: u.type === 'engineer' ? 'blood' : 'rubble', life: 25 });
  floatText(u.x, u.y - 30, DEF[u.type].name + ' lost!', '#ff6b6b');
}

// ---------- air support & specials ----------
function castAbility(id, x, y) {
  const a = ABIL[id];
  if ((g.abCd[id] || 0) > 0) { floatText(x, y, 'Recharging', '#9aa6b2'); return sfx('deny'); }
  if (!spend(a.cost)) { floatText(x, y, 'Need ' + a.cost + ' coins', '#ff6b6b'); return; }
  g.abCd[id] = a.cd;
  const P = abilPower();
  const dir = rand(0, Math.PI * 2), dx = Math.cos(dir), dy = Math.sin(dir);
  const src = g.abStats[id] || (g.abStats[id] = { dmgDone: 0, casts: 0 });
  src.casts++;
  switch (id) {
    case 'fighter': g.air.push({ kind: 'fighter', x: x - dx * 900, y: y - dy * 900, vx: dx * 760, vy: dy * 760, t: 0, life: 2.5, gunT: 0, P, src }); sfx('jet'); break;
    case 'bomber': g.air.push({ kind: 'bomber', x: x - dx * 900, y: y - dy * 900, vx: dx * 420, vy: dy * 420, t: 0, life: 4.4, tx: x, ty: y, dropT: 0, P, src, statSrc: src }); sfx('jet'); break;
    case 'airstrike':
      for (let i = 0; i < 3; i++) {
        const off = (i - 1) * 70;
        g.air.push({ kind: 'strikejet', x: x - dx * 900 - dy * off, y: y - dy * 900 + dx * off, vx: dx * 650, vy: dy * 650, t: -i * 0.25, life: 2.9, tx: x - dy * off * 0.6, ty: y + dx * off * 0.6, dropped: 0, P, src, statSrc: src });
      }
      sfx('jet'); break;
    case 'heli': g.air.push({ kind: 'heli', x: x - dx * 700, y: y - dy * 700, tx: x, ty: y, t: 0, phase: 'in', hover: 12, cd: 0, rotor: 0, ang: dir, P, src, statSrc: src }); break;
    case 'gunship': g.air.push({ kind: 'gunship', cx: x, cy: y, x: x - 700, y, t: 0, a: Math.PI, phase: 'in', time: 10, cd: 0, P, src, statSrc: src }); sfx('jet'); break;
    case 'missile':
      for (let i = 0; i < 6; i++) g.air.push({ kind: 'skymissile', x: x + rand(-110, 110), y: y + rand(-110, 110), t: -i * 0.16, fall: 0.7, P, src });
      sfx('missile'); break;
    case 'orbital': g.air.push({ kind: 'orbital', x, y, t: 0, P, src }); sfx('laser'); break;
    case 'emp':
      g.air.push({ kind: 'emp', x, y, t: 0 });
      for (const z of g.zombies) if (Math.hypot(z.x - x, z.y - y) < 240) { z.stun = 4; src.stunned = (src.stunned || 0) + 1; hurt(z, 2 * P, src); }
      sfx('emp'); buzz(60); break;
    case 'nuke': g.air.push({ kind: 'nuke', x, y, t: 0, P, src }); sfx('siren'); break;
    case 'swarm':
      for (let i = 0; i < 8; i++) { const u = deployUnit('drone', x + Math.cos(i * 0.785) * 60, y + Math.sin(i * 0.785) * 60, { free: true, life: 20, quiet: true, lvl: Math.min(3, 1 + Math.floor(g.level / 3)) }); u.statSrc = src; }
      floatText(x, y - 40, 'Drone swarm!', '#3fd0ff'); sfx('build'); break;
    case 'repair': g.air.push({ kind: 'repair', x: (HQX + 0.5) * CELL, y: (HQY + 0.5) * CELL, tx: x, ty: y, t: 0, phase: 'in', time: 10, src }); sfx('build'); break;
    case 'supply': g.air.push({ kind: 'supply', x, y, t: 0, fall: 2.6, src }); sfx('jet'); break;
  }
  floatText(x, y - 20, a.name + '!', '#ffcc33');
}
function updateAir(dt) {
  for (const a of g.air) {
    a.t += dt;
    if (a.t < 0) continue;
    switch (a.kind) {
      case 'fighter': {
        a.x += a.vx * dt; a.y += a.vy * dt; a.gunT -= dt;
        if (a.gunT <= 0) {
          a.gunT = 0.05;
          const sp = Math.hypot(a.vx, a.vy), fx = a.x + a.vx / sp * 140, fy = a.y + a.vy / sp * 140;
          for (const z of g.zombies) if (Math.hypot(z.x - fx, z.y - fy) < 55) hurt(z, 2.4 * a.P, a.src);
          g.tracers.push({ x1: a.x, y1: a.y, x2: fx + rand(-25, 25), y2: fy + rand(-25, 25), t: 0.06, c: '255,220,120', w: 2 });
          g.fx.push({ k: 'p', x: fx + rand(-30, 30), y: fy + rand(-30, 30), vx: 0, vy: 0, life: 0.25, c: '#c8a070', s: 4 });
          sfx('shot');
        }
        if (a.t > a.life) a.done = true; break;
      }
      case 'bomber':
        a.x += a.vx * dt; a.y += a.vy * dt; a.dropT -= dt;
        if (Math.hypot(a.x - a.tx, a.y - a.ty) < 280 && a.dropT <= 0) { a.dropT = 0.1; lob(a, a.x, a.y, 0.55, 14 * a.P, 75, 'bomb', { arc: -40, crater: true }); }
        if (a.t > a.life) a.done = true; break;
      case 'strikejet':
        a.x += a.vx * dt; a.y += a.vy * dt;
        if (a.dropped < 2 && Math.hypot(a.x - a.tx, a.y - a.ty) < 120) { a.dropped++; lob(a, a.tx + rand(-110, 110), a.ty + rand(-110, 110), 0.6, 16 * a.P, 85, 'bomb', { arc: -40, crater: true, fire: 3 }); }
        if (a.t > a.life) a.done = true; break;
      case 'heli':
        a.rotor += dt * 40; a.flash = (a.flash || 0) - dt;
        if (a.phase === 'in') { const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy); a.ang = Math.atan2(dy, dx); if (d < 8) a.phase = 'hover'; else { a.x += dx / d * Math.min(d, 320 * dt); a.y += dy / d * Math.min(d, 320 * dt); } }
        else if (a.phase === 'hover') {
          a.hover -= dt; a.cd -= dt;
          const t = pickTarget(a.x, a.y, 300);
          if (t) { a.ang = lerpAngle(a.ang, Math.atan2(t.y - a.y, t.x - a.x), dt * 6); if (a.cd <= 0) { fire(a, t, 1.3 * a.P, '#ffd27a', 0.08, 30); a.cd = 0.1; } }
          if (a.hover <= 0) { a.phase = 'out'; a.vx = Math.cos(a.ang) * 360; a.vy = Math.sin(a.ang) * 360; }
        } else { a.x += a.vx * dt; a.y += a.vy * dt; if (a.t > 30) a.done = true; }
        break;
      case 'gunship':
        if (a.phase === 'in') { a.x += 520 * dt; if (a.x >= a.cx - 180) a.phase = 'circle'; }
        else if (a.phase === 'circle') {
          a.a += dt * 0.9; a.x = a.cx + Math.cos(a.a) * 180; a.y = a.cy + Math.sin(a.a) * 180; a.time -= dt; a.cd -= dt;
          if (a.cd <= 0) { const t = pickTarget(a.cx, a.cy, 320); if (t) { lob(a, t.x, t.y, 0.35, 8 * a.P, 55, 'shell', { arc: 0 }); a.flashT = 0.08; a.aim = Math.atan2(t.y - a.y, t.x - a.x); } a.cd = 0.45; }
          if (a.time <= 0) a.phase = 'out';
        } else { a.x += 520 * dt; if (a.x > WW + 400) a.done = true; }
        a.flashT = (a.flashT || 0) - dt;
        break;
      case 'skymissile':
        if (a.t >= a.fall) { explode(a.x, a.y, 16 * a.P, 80, a.src, { crater: true, fire: 2 }); a.done = true; }
        else if (Math.random() < 0.6) g.fx.push({ k: 'smoke', x: a.x + rand(-4, 4), y: a.y - (1 - a.t / a.fall) * 600, vx: 0, vy: 0, life: 0.6, s: 0.25 });
        break;
      case 'orbital':
        if (a.t >= 1.2 && !a.fired) { a.fired = true; explode(a.x, a.y, 70 * a.P, 115, a.src, { crater: true }); for (let i = 0; i < 4; i++) g.fires.push({ x: a.x + rand(-60, 60), y: a.y + rand(-60, 60), r: 50, t: 6, dps: 6 * a.P, src: a.src }); g.flash = 0.35; buzz(120); }
        if (a.t > 2.1) a.done = true; break;
      case 'emp': if (a.t > 0.7) a.done = true; break;
      case 'nuke':
        if (a.t >= 2.5 && !a.fired) {
          a.fired = true; g.flash = 1; g.shake = 26; buzz([200, 80, 300]);
          explode(a.x, a.y, 260 * a.P, 340, a.src, { crater: true });
          for (let i = 0; i < 10; i++) g.fires.push({ x: a.x + rand(-220, 220), y: a.y + rand(-220, 220), r: 60, t: 8, dps: 8 * a.P, src: a.src });
        }
        if (a.t > 4) a.done = true; break;
      case 'repair':
        if (a.phase === 'in') { const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy); if (d < 6) a.phase = 'fix'; else { a.x += dx / d * Math.min(d, 280 * dt); a.y += dy / d * Math.min(d, 280 * dt); } }
        else if (a.phase === 'fix') {
          a.time -= dt; a.beams = [];
          const R = 260, rate = 40 * dt;
          for (const f of g.fences.values()) if (Math.hypot(f.mx - a.x, f.my - a.y) < R && f.hp < f.max) { const v = Math.min(rate, f.max - f.hp); f.hp += v; a.src.dmgDone += v; if (a.beams.length < 5) a.beams.push([f.mx, f.my]); }
          for (const s of g.structs.values()) if (Math.hypot(s.x - a.x, s.y - a.y) < R && s.hp < s.max) { const v = Math.min(rate, s.max - s.hp); s.hp += v; a.src.dmgDone += v; if (a.beams.length < 8) a.beams.push([s.x, s.y]); }
          for (const u of g.units) if (Math.hypot(u.x - a.x, u.y - a.y) < R && u.hp < u.max) { const v = Math.min(rate, u.max - u.hp); u.hp += v; a.src.dmgDone += v; }
          const h = g.hero; if (!h.dead && Math.hypot(h.x - a.x, h.y - a.y) < R) h.hp = Math.min(h.max, h.hp + 20 * dt);
          if (a.time <= 0) a.phase = 'out';
        } else { a.y -= 300 * dt; if (a.t > 25) a.done = true; }
        break;
      case 'supply':
        if (a.t >= a.fall) {
          a.done = true; a.src.dropped = (a.src.dropped || 0) + 1;
          dropPickup('money', a.x, a.y, 80 + 20 * g.level); dropPickup('health', a.x + 34, a.y); dropPickup('ammo', a.x - 34, a.y); dropPickup('power', a.x, a.y + 34);
          for (let i = 0; i < 8; i++) g.fx.push({ k: 'smoke', x: a.x + rand(-30, 30), y: a.y + rand(-20, 20), vx: rand(-30, 30), vy: rand(-20, 0), life: 0.8, s: 0.4 });
          sfx('build');
        }
        break;
    }
  }
  g.air = g.air.filter(a => !a.done);
}

// ---------- Blight & Nests (Creeper World-style spreading goo) ----------
// The map is split into 20px cells; each holds a blight depth that flows to lower neighbours like a fluid.
// Intact walls hold it back up to their height; anything deeper spills over and eats the wall.
const BC = 20, BGW = Math.ceil(WW / BC), BGH = Math.ceil(WH / BC);
const WALL_HOLD = [0, 2.2, 4.5, 7];           // blight depth each fence level holds back
let bDepth = new Float32Array(BGW * BGH), bNext = new Float32Array(BGW * BGH);
let bCanvas = null, bCtx = null, bImg = null;
const bIdx = (x, y) => clamp(Math.floor(y / BC), 0, BGH - 1) * BGW + clamp(Math.floor(x / BC), 0, BGW - 1);
const blightAt = (x, y) => bDepth[bIdx(x, y)];
function resetBlight() { bDepth.fill(0); bNext.fill(0); g.blightT = 0; g.bTarget = null; }
function wallBetween(ax, ay, bx, by) {
  // fence on the 80px-cell boundary between two blight cells, if any
  if (ax !== bx) { const ex = Math.max(ax, bx) * BC; if (ex % CELL) return null; return g.fences.get((ex / CELL) + ',' + Math.floor(ay * BC / CELL) + ',W') || null; }
  const ey = Math.max(ay, by) * BC; if (ey % CELL) return null; return g.fences.get(Math.floor(ax * BC / CELL) + ',' + (ey / CELL) + ',N') || null;
}
function placeNests(level) {
  g.nests = [];
  const n = Math.min(4, 1 + Math.floor(level / 2));
  const R = rng(level * 104729 + 7), hx = (HQX + 0.5) * CELL, hy = (HQY + 0.5) * CELL;
  let tries = 0;
  while (g.nests.length < n && tries++ < 300) {
    const x = 90 + R() * (WW - 180), y = 80 + R() * (WR * CELL - 220);
    if (inPond(x, y) || g.nests.some(o => Math.hypot(o.x - x, o.y - y) < 330)) continue;
    const hp = 650 * g.cfg.hpMul;
    g.nests.push({ nest: true, x, y, r: 42, hp, max: hp, hitT: 0, emit: 2.6 + 0.55 * level, spawnT: 6 + R() * 4, t: R() * 6 });
  }
}
// the map is already infested when you arrive
function seedBlight() {
  for (const n of g.nests) for (let k = 0; k < 260; k++) {
    const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 230;
    const i = bIdx(n.x + Math.cos(a) * r, n.y + Math.sin(a) * r); bDepth[i] = Math.min(10, bDepth[i] + (1 - r / 230) * 2.2);
  }
}
const ASSAULT_LOCKED = new Set(['bus', 'tank', 'apc', 'mech', 'artillery', 'rocket', 'drone', 'bunker']);
const lockedNow = type => g.stage !== 'assault' && ASSAULT_LOCKED.has(type);
function stageUpdate(dt) {
  if (g.stage === 'land') {
    g.landT -= dt;
    if (g.landT <= 0) {
      g.stage = 'establish'; g.liftT = 2.2; g.shake = 16; buzz([60, 30, 120]); sfx('bigboom');
      const hx = (HQX + 0.5) * CELL, hy = (HQY + 0.5) * CELL;
      for (let i = 0; i < 28; i++) { const a = i / 28 * 6.283 + rand(-0.1, 0.1), sp = rand(120, 200); g.fx.push({ k: 'smoke', dust: true, x: hx + Math.cos(a) * 40, y: hy + 10 + Math.sin(a) * 26, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, life: rand(0.9, 1.5), s: rand(0.8, 1.2) }); }
      g.fx.push({ k: 'ring', x: hx, y: hy + 10, t: 0, r: 220, c: '226,196,150' });
      cleanBlight(hx, hy, 260, 20);
      g.banner = { text: 'LEVEL ' + g.level + ' · TOUCHDOWN', sub: (g.landSub ? g.landSub + ' · ' : '') + '20 s to build, then the horde comes', t: 3.4 };
      g.estT = TEST && !window.__estT ? 1e9 : 20;
      if (g.level === 1) { say('cmd', 'Welcome to the Last Gate, soldier. Zombies drop coins. Grab them and build!', 'l1a'); say('cmd', 'Stand on a glowing pad to spend your coins. The yellow arrow shows you where.', 'l1b'); }
      if (g.rescues.length) say('cmd', 'Survivors are stranded out there. Walk to the green pads to bring them in!', 'resc');
      if (g.night) say('cmd', 'Night mission. It is hard to see in the dark, so stay near the lights!', 'night');
    }
    return;
  }
  if (g.liftT > 0) g.liftT -= dt;
  if (g.stage === 'establish') { g.estT -= dt; if (g.estT <= 0) establishBase(); }
  else if (g.phase === 'break' && g.breakT > 0 && !g.outro) { g.breakT -= dt; if (g.breakT <= 0) startWave(); }
  // land income: every tile you hold makes coins (Creeper World collectors)
  g.incomeAcc += g.owned.size * (g.stage === 'establish' ? 0.22 : 0.1) * (hqLvl() >= 4 ? 1.25 : 1) * dt;
  if (g.incomeAcc >= 1) { const c = Math.floor(g.incomeAcc); g.incomeAcc -= c; g.coins += c; g.earned += c; }
}
// the player decides when the base is established (any size from the minimum up)
function establishBase() {
  if (g.stage !== 'establish') { sfx('deny'); return false; }
  g.stage = 'assault'; g.phase = 'break'; g.breakT = TEST && !window.__estT ? 0 : 6; sfx('win'); buzz([80, 40, 80]);
  const chest = Math.floor(g.coins);
  g.warChest = chest;
  g.banner = { text: 'BASE ESTABLISHED', sub: g.owned.size + ' tiles · war chest of ' + chest + ' coins carried into the Assault', t: 3.6 };
  floatText(g.hero.x, g.hero.y - 50, '🪙 ' + chest + ' → Assault', '#ffcc33');
  return true;
}
const establishRect = () => ({ x: W / 2 - 115, y: HUD_H + 16, w: 230, h: 40 });
function nestDestroyed(n) {
  n.hp = 0; g.shake = 18; buzz([80, 40, 160]);
  explode(n.x, n.y, 0, 150, null, { visual: true, crater: true });
  const reward = 80 + 30 * g.level; g.coins += reward; g.earned += reward;
  floatText(n.x, n.y - 50, 'NEST DESTROYED  +' + reward, '#ffcc33');
  for (let i = 0; i < 8; i++) spawnCoinFx(n.x + rand(-40, 40), n.y + rand(-40, 40), i * 0.05);
  g.nests = g.nests.filter(o => o.hp > 0);
  if (!g.nests.length) { g.banner = { text: 'ALL NESTS DESTROYED', sub: 'The blight is broken. Level cleared!', t: 3 }; g.nestWin = 1.6; }
}
function cleanBlight(x, y, r, amount) {
  const c0 = Math.floor((x - r) / BC), c1 = Math.floor((x + r) / BC), r0 = Math.floor((y - r) / BC), r1 = Math.floor((y + r) / BC);
  for (let cy = Math.max(0, r0); cy <= Math.min(BGH - 1, r1); cy++) for (let cx = Math.max(0, c0); cx <= Math.min(BGW - 1, c1); cx++) {
    const d = Math.hypot((cx + 0.5) * BC - x, (cy + 0.5) * BC - y); if (d > r) continue;
    const i = cy * BGW + cx; bDepth[i] = Math.max(0, bDepth[i] - amount * (1 - 0.5 * d / r));
  }
}
function updateBlight(dt) {
  if (!g.nests) return;
  for (const n of g.nests) { n.t += dt; n.hitT -= dt; }
  g.blightT += dt;
  if (g.blightT < 0.1) return;
  const step = g.blightT; g.blightT = 0;
  // nests ooze (slower between waves)
  const rate = g.phase === 'wave' || g.stage === 'establish' ? 1 : 0.35;
  for (const n of g.nests) {
    const i = bIdx(n.x, n.y); bDepth[i] = Math.min(14, bDepth[i] + n.emit * rate * step * 10);
    // nests also send out a few zombies during waves
    if (g.phase === 'wave') { n.spawnT -= step; if (n.spawnT <= 0) { n.spawnT = Math.max(3, 9 - g.level * 0.5); spawnZombie(Math.random() < 0.25 ? 'runner' : 'walker', 0, { x: n.x + rand(-30, 30), y: n.y + rand(-30, 30) }).fromNest = true; } }
  }
  // flow: each cell shares with its right and lower neighbour
  bNext.set(bDepth);
  const K = 0.22;
  const wallLoad = new Map();
  for (let y = 0; y < BGH; y++) for (let x = 0; x < BGW; x++) {
    const i = y * BGW + x, d = bDepth[i];
    for (let k = 0; k < 2; k++) {
      const nx = x + (k === 0 ? 1 : 0), ny = y + (k === 1 ? 1 : 0);
      if (nx >= BGW || ny >= BGH) continue;
      const j = ny * BGW + nx, e = bDepth[j];
      if (d < 0.02 && e < 0.02) continue;
      let flow = (d - e) * K;
      const f = wallBetween(x, y, nx, ny);
      if (f && f.hp > 0) {
        const hold = WALL_HOLD[f.tier || 1];
        const hi = Math.max(d, e), lo = Math.min(d, e);
        flow = Math.max(0, hi - hold - lo) * K * (d > e ? 1 : -1);
        if (hi > 0.3) wallLoad.set(f, Math.max(wallLoad.get(f) || 0, hi));
      }
      bNext[i] -= flow; bNext[j] += flow;
    }
  }
  for (let i = 0; i < bNext.length; i++) { let v = bNext[i] * 0.9985 - 0.0008; bDepth[i] = v > 0 ? Math.min(14, v) : 0; }
  // blight eats walls it presses against, buildings it covers, and the HQ
  for (const [f, depth] of wallLoad) { f.hp -= depth * 2.2 * step * shieldMul(f.mx, f.my); f.hitT = Math.max(f.hitT, 0.2); if (f.hp <= 0) { f.hp = 0; g.alerts.push({ x: f.mx, y: f.my, t: 3 }); } }
  for (const s of g.structs.values()) { const d = blightAt(s.x, s.y); if (d > 0.4) { s.hp -= d * 4 * step * shieldMul(s.x, s.y); s.hitT = 0.2; if (s.hp <= 0 && g.structs.get(ck(s.cx, s.cy)) === s) destroyStruct(s); } }
  const hq = blightAt((HQX + 0.5) * CELL, (HQY + 0.5) * CELL);
  if (hq > 1) { g.hqBlight = (g.hqBlight || 0) + step; if (g.hqBlight > 5) { g.hqBlight = 0; g.base.hp -= 1; g.shake = 10; sfx('base'); buzz(80); floatText((HQX + 0.5) * CELL, (HQY + 0.5) * CELL - 40, '-1 HQ (blight)', '#c070ff'); } }
  else g.hqBlight = 0;
  // cleanser towers spray foam that dissolves blight
  for (const s of g.structs.values()) if (s.type === 'cleanser') {
    const R = DEF.cleanser.range * lv(s).range;
    cleanBlight(s.x, s.y, R, (4 + 3 * s.lvl) * step * coreBoost(s.x, s.y));
  }
  for (const f of g.fires) cleanBlight(f.x, f.y, f.r, 3 * step);
  // where to aim if there are no zombies: the deepest nearby blight (cached)
  g.bPeak = null;
}
// deepest blight cell within range of (x, y), sampled on a coarse grid
function blightTarget(x, y, range) {
  let best = null, bd = 0.8;
  const c0 = Math.max(0, Math.floor((x - range) / BC)), c1 = Math.min(BGW - 1, Math.floor((x + range) / BC));
  const r0 = Math.max(0, Math.floor((y - range) / BC)), r1 = Math.min(BGH - 1, Math.floor((y + range) / BC));
  for (let cy = r0; cy <= r1; cy += 2) for (let cx = c0; cx <= c1; cx += 2) {
    const d = bDepth[cy * BGW + cx]; if (d <= bd) continue;
    const px = (cx + 0.5) * BC, py = (cy + 0.5) * BC;
    const dist = Math.hypot(px - x, py - y); if (dist > range) continue;
    const w = d + (inBase(px, py) ? 3 : 0) - dist / 300;
    if (w > bd) { bd = w; best = { x: px, y: py, depth: d, blight: true }; }
  }
  return best;
}
// towers with nothing to shoot fire at the blight instead
function shootBlight(s, dt, range) {
  s.bScanT = (s.bScanT || 0) - dt;
  if (s.bScanT <= 0) { s.bPt = blightTarget(s.x, s.y, range); s.bScanT = 0.4; }
  const p = s.bPt; if (!p) return;
  s.ang = lerpAngle(s.ang, Math.atan2(p.y - s.y, p.x - s.x), dt * 10);
  if (s.type === 'gun') s.mz = gunMuzzle(s);
  else if (LOOK[s.type]) { const lk = lookOf(s); s.flip = lookFlip(lk, p.x - s.x); s.mz = muzzleAt(lk.k, s.x, structFoot(s), lk.w, s.flip); }
  const from = s.mz || { x: s.x, y: s.y - 40 };
  if (s.type === 'laser') { s.beam = p; cleanBlight(p.x, p.y, 34, 9 * dt * lv(s).dmg); return; }
  if (s.cd > 0) return;
  const d = DEF[s.type];
  if (s.type === 'cannon' || s.type === 'mortar' || s.type === 'missile') {
    lob(s, p.x, p.y, s.type === 'mortar' ? 1.2 : 0.5, 0, d.splash || 60, s.type === 'mortar' ? 'mortar' : 'shell', { arc: s.type === 'mortar' ? 150 : 14 });
    s.cd = 1 / (d.rate || 1); s.recoil = 1; return;
  }
  if (s.type === 'tesla') { g.bolts.push({ pts: [[from.x, from.y], [p.x, p.y]], t: 0.15 }); cleanBlight(p.x, p.y, 50, 2.5 * lv(s).dmg); s.cd = 1 / d.rate; s.fireT = 0.33; return; }
  g.tracers.push({ x1: from.x, y1: from.y, x2: p.x + rand(-8, 8), y2: p.y + rand(-8, 8), t: 0.07, c: '255,226,122', w: 2 });
  cleanBlight(p.x, p.y, 24, s.type === 'sniper' ? 3 : 0.6 * lv(s).dmg);
  s.cd = isGatling(s) ? 1 / 10 : 1 / (d.rate || 4); s.fireT = 0.33;
  if (Math.random() < 0.3) g.fx.push({ k: 'p', x: p.x, y: p.y, vx: rand(-50, 50), vy: rand(-60, -10), life: 0.25, c: '#b86cff', s: 3 });
}
function drawBlight() {
  if (!bCanvas) { bCanvas = document.createElement('canvas'); bCanvas.width = BGW; bCanvas.height = BGH; bCtx = bCanvas.getContext('2d'); bImg = bCtx.createImageData(BGW, BGH); }
  const px = bImg.data, tw = g.time;
  for (let i = 0; i < bDepth.length; i++) {
    const d = bDepth[i], o = i * 4;
    if (d < 0.08) { px[o + 3] = 0; continue; }
    // thin film is dark violet, deep pools turn toxic green at the centre, with a slow wet shimmer
    const k = Math.min(1, d / 7), shim = 0.5 + 0.5 * Math.sin(tw * 2.2 + (i % BGW) * 0.45 + Math.floor(i / BGW) * 0.3);
    const deep = Math.max(0, (d - 3.5) / 6);
    px[o] = 92 + 50 * k + 30 * shim - 60 * deep; px[o + 1] = 22 + 40 * shim * k + 170 * deep; px[o + 2] = 140 + 70 * k - 80 * deep;
    px[o + 3] = Math.min(238, 150 + d * 30);
  }
  bCtx.putImageData(bImg, 0, 0);
  ctx.save(); ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.45; ctx.drawImage(bCanvas, 4, 6, BGW * BC, BGH * BC);       // shadow under the goo
  ctx.globalAlpha = 1; ctx.drawImage(bCanvas, 0, 0, BGW * BC, BGH * BC);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.18; ctx.drawImage(bCanvas, -3, -4, BGW * BC, BGH * BC);   // glossy highlight
  ctx.restore();
}
function drawNest(n) {
  const p = 0.5 + 0.5 * Math.sin(n.t * 3), x = n.x, y = n.y, hit = n.hitT > 0;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 6, y + 18, 56, 22, 0, 0, 6.283); ctx.fill();
  if (gmOk('nest')) {
    const w = 120 * (1 + 0.04 * Math.sin(n.t * 3));
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(x, y - 14, 30 + p * 12, 'rgba(190,90,255,' + (0.15 + 0.15 * p) + ')'); ctx.restore();
    if (hit) { ctx.save(); ctx.filter = 'brightness(1.8)'; }
    drawGm('nest', x, y + 26, w);
    if (hit) ctx.restore();
    if (Math.random() < 0.03) g.fx.push({ k: 'fog', x: x + rand(-30, 30), y: y - 20, vx: rand(-14, 14), vy: rand(-16, -6), life: 2.4, s: rand(0.25, 0.4) });
    hpBar(x, y - 64, 70, n.hp / n.max);
    ctx.fillStyle = '#d6a8ff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center'; ctx.fillText('NEST', x, y - 70);
    return;
  }
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = hit ? '#e8d0ff' : '#3b1450';
  ctx.beginPath();
  for (let i = 0; i <= 16; i++) { const a = i / 16 * 6.283, r = 46 + Math.sin(a * 5 + n.t * 2) * 6; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.7 - 6); }
  ctx.fill();
  ctx.strokeStyle = '#7a2ea0'; ctx.lineWidth = 4;
  for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.3; ctx.beginPath(); ctx.moveTo(0, -10); ctx.quadraticCurveTo(Math.cos(a) * 22, Math.sin(a) * 14 - 14, Math.cos(a) * 42, Math.sin(a) * 28 - 6); ctx.stroke(); }
  ctx.globalCompositeOperation = 'lighter';
  circle(0, -12, 16 + p * 8, 'rgba(160,255,80,' + (0.35 + 0.3 * p) + ')');
  circle(0, -12, 8, '#d6ff8a');
  ctx.restore();
  hpBar(x, y - 64, 70, n.hp / n.max);
  ctx.fillStyle = '#d6a8ff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center'; ctx.fillText('NEST', x, y - 70);
}
// coded Cleanser tower: tank of foam with a spray nozzle
function drawCleanser(s) {
  const x = s.x, fy = structFoot(s), R = DEF.cleanser.range * lv(s).range;
  ctx.setLineDash([5, 9]); circle(x, s.y, R, 'rgba(160,240,255,0.04)', 'rgba(160,240,255,0.35)', 2); ctx.setLineDash([]);
  ctx.save(); ctx.translate(x, fy);
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(4, -4, 36, 14, 0, 0, 6.283); ctx.fill();
  octagon(0, -10, 34, 15); ctx.fillStyle = '#2a3142'; ctx.fill(); ctx.strokeStyle = '#d9a93a'; ctx.lineWidth = 2; ctx.stroke();
  const tank = ctx.createLinearGradient(-18, 0, 18, 0); tank.addColorStop(0, '#9ad8e8'); tank.addColorStop(0.5, '#e8fbff'); tank.addColorStop(1, '#6fb6c8');
  ctx.fillStyle = tank; ctx.fillRect(-18, -60, 36, 46); ctx.beginPath(); ctx.ellipse(0, -60, 18, 7, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#2a3142'; ctx.lineWidth = 2; ctx.strokeRect(-18, -60, 36, 46);
  ctx.fillStyle = '#3fd0ff'; ctx.fillRect(-18, -40, 36, 5);
  const a = g.time * 1.2 + x, nx = Math.cos(a) * 26, ny = Math.sin(a) * 12;
  ctx.strokeStyle = '#4a5568'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, -66); ctx.lineTo(nx, -70 + ny); ctx.stroke();
  ctx.restore();
  if (Math.random() < 0.6) { const ang = g.time * 1.2 + x; g.fx.push({ k: 'p', x: x + Math.cos(ang) * 26, y: fy - 70 + Math.sin(ang) * 12, vx: Math.cos(ang) * 120, vy: Math.sin(ang) * 70 + 20, life: 0.8, c: Math.random() < 0.5 ? '#e8fbff' : '#9ad8e8', s: 4 }); }
  ctx.fillStyle = '#3fd0ff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★'.repeat(s.lvl), x, fy + 12);
  if (s.hp < s.max) hpBar(x, fy - 84, 44, s.hp / s.max);
}

// ---------- update ----------
function update(dt) {
  g.time += dt;
  if (g.banner) { g.banner.t -= dt; if (g.banner.t <= 0) g.banner = null; }
  g.shake = Math.max(0, g.shake - dt * 30);
  g.flash = Math.max(0, g.flash - dt);
  g.grenadeCd = Math.max(0, g.grenadeCd - dt);
  for (const k in g.abCd) g.abCd[k] = Math.max(0, g.abCd[k] - dt);
  g.buff.ammo = Math.max(0, g.buff.ammo - dt); g.buff.power = Math.max(0, g.buff.power - dt);
  stageUpdate(dt);
  if (g.stage === 'land') { for (const f of g.fx) { if (f.life !== undefined) f.life -= dt; } return; }

  for (const m of g.marks) {
    m.t -= dt;
    if (m.t <= 0) for (const ty of m.types) spawnZombie(ty, 0, { x: clamp(m.x + rand(-70, 70), 20, WW - 20), y: clamp(m.y + rand(-70, 70), 20, WR * CELL - 60) });
  }
  if (g.marks.length) g.marks = g.marks.filter(m => m.t > 0);
  if (g.phase === 'wave') {
    if (g.spawnQueue.length) {
      g.spawnT -= dt;
      if (g.spawnT <= 0) {
        const burst = Math.random() < 0.35 ? Math.min(10 + Math.floor(Math.random() * 20), g.spawnQueue.length) : 1;
        const dir = g.dirs[Math.floor(Math.random() * g.dirs.length)];
        const types = g.spawnQueue.splice(0, burst);
        if (burst > 1 || types[0] === 'boss' || types[0] === 'brute') {
          // warn first: a red skull marks where the pack is about to come out
          const fp = frontPoint(dir);
          g.marks.push({ x: fp.x, y: fp.y, t: 1.3, types, boss: types.includes('boss') });
        } else spawnZombie(types[0], dir);
        g.spawnT = g.spawnGap * rand(0.6, 1.4) * (burst > 1 ? 2 : 1);
      }
    } else if (!g.zombies.length && !g.marks.length && g.bossDue) {
      g.bossDue = false;
      const fp = frontPoint(6);
      g.marks.push({ x: fp.x, y: fp.y, t: 2.6, types: ['boss'], boss: true });
      g.banner = { text: '💀 BOSS INCOMING 💀', sub: 'It is coming alone. Get ready!', t: 2.8 };
      say('cmd', 'Something huge is coming. Hold the line, soldier!'); g.shake = 10; sfx('wave'); buzz([100, 60, 100]);
    } else if (!g.zombies.length && !g.marks.length) {
      const bonus = 20 + 6 * g.wave + 3 * g.level;
      g.coins += bonus; g.earned += bonus;
      if (g.wave >= g.cfg.waves) return levelWon();
      g.phase = 'break'; g.breakT = TEST && !window.__estT ? 0 : 10;
      g.banner = { text: 'WAVE CLEARED', sub: '+' + bonus + ' coins · next wave in 10 s', t: 2.4 };
    }
  }

  const h = g.hero;
  if (h.dead) {
    h.respawnT -= dt;
    if (h.respawnT <= 0) { h.dead = false; h.hp = h.max; h.x = (HQX + 0.5) * CELL; h.y = (HQY + 1.5) * CELL; floatText(h.x, h.y - 40, 'Back in action!', '#4cd964'); }
  } else {
    h.hurtT -= dt;
    if (h.hurtT < -2.5) h.hp = Math.min(h.max, h.hp + (inBase(h.x, h.y) ? 14 : 4) * dt);
    const lk = ck(cellOf(h.x), cellOf(h.y)), loot = g.loot.get(lk);
    if (loot && Math.hypot(h.x - (cellOf(h.x) + 0.5) * CELL, h.y - (cellOf(h.y) + 0.5) * CELL) < 34) {
      g.loot.delete(lk); g.coins += loot; g.earned += loot;
      floatText(h.x, h.y - 30, '+' + loot + ' loot!', '#ffcc33');
      for (let i = 0; i < 6; i++) spawnCoinFx(h.x + rand(-20, 20), h.y + rand(-20, 20), i * 0.05);
    }
    for (const p of g.pickups) {
      if (p.got || Math.hypot(p.x - h.x, p.y - h.y) > 36) continue;
      p.got = true; sfx('pickup');
      if (p.type === 'health') { h.hp = Math.min(h.max, h.hp + 50); floatText(h.x, h.y - 40, '+50 health', '#4cd964'); }
      if (p.type === 'ammo') { g.buff.ammo = 12; floatText(h.x, h.y - 40, 'Rapid fire!', '#ffcc33'); }
      if (p.type === 'power') { g.buff.power = 12; floatText(h.x, h.y - 40, 'Double damage!', '#3fd0ff'); }
      if (p.type === 'money') { g.coins += p.v; g.earned += p.v; floatText(h.x, h.y - 40, '+' + p.v, '#ffcc33'); for (let i = 0; i < 6; i++) spawnCoinFx(p.x, p.y, i * 0.05); }
    }
  }
  for (const p of g.pickups) p.t += dt;
  g.pickups = g.pickups.filter(p => !p.got && p.t < 25);

  // blight hurts and slows people standing in it
  const hb = h.dead ? 0 : blightAt(h.x, h.y);
  if (hb > 0.5) { h.hp -= hb * 3 * dt; h.hurtT = 0; if (h.hp <= 0 && !h.dead) heroDown(); }
  for (const sd of g.soldiers) { const d = blightAt(sd.x, sd.y); if (d > 0.5 && !sd.inside) { sd.hp -= d * 3 * dt; sd.hurtT = 0; } }
  for (const u of g.units) { if (DEF[u.type].fly) continue; const d = blightAt(u.x, u.y); if (d > 0.5) { u.hp -= d * 2.5 * dt; u.hitT = 0.1; } }
  // analog stick with a little acceleration so the hero starts and stops smoothly
  let wantX = 0, wantY = 0;
  if (g.joy && !h.dead) {
    const jx = g.joy.x - g.joy.ox, jy = g.joy.y - g.joy.oy, m = Math.hypot(jx, jy);
    if (m > 5) { const k = Math.min(1, (m - 5) / (JOY_R - 5)) * 240 * g.perk.speed / m; wantX = jx * k; wantY = jy * k; }
  }
  const acc = Math.min(1, dt * (wantX || wantY ? 14 : 18));
  h.vx = (h.vx || 0) + (wantX - (h.vx || 0)) * acc; h.vy = (h.vy || 0) + (wantY - (h.vy || 0)) * acc;
  if (!h.dead && (Math.abs(h.vx) > 1 || Math.abs(h.vy) > 1)) { const sl = hb > 0.5 ? 0.6 : 1; h.x = clamp(h.x + h.vx * dt * sl, 16, WW - 16); h.y = clamp(h.y + h.vy * dt * sl, 16, WH - 16); }
  const hs = heroStats();
  h.cd -= dt; h.flash -= dt;
  { const sp = Math.hypot(h.vx || 0, h.vy || 0);
    if (!h.dead && sp > 60) { g.stepT -= dt; if (g.stepT <= 0) { g.stepT = 0.2; g.steps.push({ x: h.x, y: h.y + 12, a: Math.atan2(h.vy, h.vx), life: 3 }); if (g.steps.length > 30) g.steps.shift(); if (sp > 150 && Math.random() < 0.5) g.fx.push({ k: 'smoke', dust: true, x: h.x - h.vx * 0.05, y: h.y + 12, vx: -h.vx * 0.2, vy: -h.vy * 0.2 - 10, life: 0.5, s: 0.18 }); } } }
  const ht = h.dead ? null : pickTarget(h.x, h.y, hs.range);
  h.tgt = ht;
  if (ht) { if (h.cd <= 0) { fire(h, ht, hs.dmg, '#7fe8ff', 0.04, 28); for (let i = 1; i <= g.perk.multi; i++) fire(h, ht, hs.dmg * 0.7, '#7fe8ff', 0.04, 28, (i % 2 ? 1 : -1) * 10 * Math.ceil(i / 2)); h.cd = 1 / hs.rate; } }
  else if (g.joy) { const jx = g.joy.x - g.joy.ox, jy = g.joy.y - g.joy.oy; if (Math.hypot(jx, jy) > 6) h.ang = Math.atan2(jy, jx); }

  const ss = soldierStats();
  const posts = g.squadMode === 'follow' ? null : guardPosts();
  for (const s of g.soldiers) {
    let tx, ty;
    if (posts) { [tx, ty] = posts[s.idx]; }
    else { s.bunker = null; const off = FORMATION[s.idx]; tx = h.x + off[0]; ty = h.y + off[1]; }
    const dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy), step = Math.min(d, 210 * dt);
    if (d > 1) { s.x += dx / d * step; s.y += dy / d * step; }
    s.inside = !!(posts && s.bunker && g.structs.get(ck(s.bunker.cx, s.bunker.cy)) === s.bunker && d < 14);
    s.hurtT = (s.hurtT || 0) - dt; s.hitT = (s.hitT || 0) - dt;
    if (s.hurtT < -3 && s.hp < s.max) s.hp = Math.min(s.max, s.hp + (s.inside ? 15 : inBase(s.x, s.y) ? 8 : 2) * dt);
    s.cd -= dt; s.flash -= dt;
    if (s.inside) continue;            // the bunker shoots for them
    const t = pickTarget(s.x, s.y, ss.range);
    if (t && s.cd <= 0) { fire(s, t, ss.dmg, '#ffe27a', 0.07, 26); s.cd = 1 / ss.rate * rand(0.9, 1.1); }
  }

  g._radars = []; g._shields = []; g._cores = [];
  for (const s of g.structs.values()) { if (s.type === 'radar') g._radars.push(s); if (s.type === 'shield') g._shields.push(s); if (s.type === 'core') g._cores.push(s); }
  for (const s of g.structs.values()) updateStruct(s, dt);
  for (const u of g.units) updateUnit(u, dt);
  for (const u of g.units) if (u.hp <= 0) destroyUnit(u);
  g.units = g.units.filter(u => u.hp > 0);
  updateAir(dt);
  updateBlight(dt);
  if (g.nestWin) { g.nestWin -= dt; if (g.nestWin <= 0) { g.nestWin = 0; g.coins += 150; return levelWon(); } }

  const shootables = g.nests && g.nests.length ? g.zombies.concat(g.nests) : g.zombies;
  for (const b of g.bullets) {
    b.px = b.x; b.py = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    for (const z of shootables) {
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
        hurt(z, b.dmg, b.src);
        g.fx.push({ k: 'p', x: b.x, y: b.y, vx: rand(-60, 60), vy: rand(-60, 60), life: 0.18, c: '#b01818', s: 2.5 });
        b.life = 0; break;
      }
    }
  }
  g.bullets = g.bullets.filter(b => b.life > 0);

  for (const r of g.lobs) {
    r.t += dt;
    const k = Math.min(1, r.t / r.dur);
    r.x = r.sx + (r.tx - r.sx) * k; r.y = r.sy + (r.ty - r.sy) * k;
    r.ang = Math.atan2(r.ty - r.sy, r.tx - r.sx);
    if (r.kind === 'mortar' && Math.random() < 0.4) g.fx.push({ k: 'smoke', x: r.x, y: r.y - Math.sin(k * Math.PI) * r.arc, vx: 0, vy: 0, life: 0.35, s: 0.15 });
    if (k >= 1) { r.done = true; explode(r.tx, r.ty, r.dmg, r.r, r.src, { crater: r.crater, fire: r.fire }); if (r.kind === 'grenade') buzz(40); }
  }
  g.lobs = g.lobs.filter(r => !r.done);

  for (const m of g.missiles) {
    m.life -= dt; m.sp = Math.min(m.small ? 560 : 480, m.sp + dt * 500);
    if (!m.target || m.target.hp <= 0) m.target = pickTarget(m.x, m.y, 260);
    if (m.target) m.ang = lerpAngle(m.ang, Math.atan2(m.target.y - m.y, m.target.x - m.x), dt * 6);
    m.x += Math.cos(m.ang) * m.sp * dt; m.y += Math.sin(m.ang) * m.sp * dt;
    m.trailT -= dt;
    if (m.trailT <= 0) { m.trailT = 0.025; g.fx.push({ k: 'smoke', x: m.x - Math.cos(m.ang) * 10, y: m.y - Math.sin(m.ang) * 10, vx: 0, vy: 0, life: 0.5, s: m.small ? 0.12 : 0.18 }); }
    const hit = m.target && Math.hypot(m.target.x - m.x, m.target.y - m.y) < m.target.r + 6;
    if (hit || m.life <= 0) { m.done = true; explode(m.x, m.y, m.dmg, m.r, m.src); }
  }
  g.missiles = g.missiles.filter(m => !m.done);

  for (const f of g.fires) {
    f.t -= dt;
    for (const z of g.zombies) if (Math.abs(z.x - f.x) < f.r && Math.abs(z.y - f.y) < f.r && Math.hypot(z.x - f.x, z.y - f.y) < f.r) hurt(z, f.dps * dt, f.src);
    if (Math.random() < dt * 4) g.fx.push({ k: 'smoke', x: f.x + rand(-f.r / 2, f.r / 2), y: f.y + rand(-f.r / 2, f.r / 2), vx: 0, vy: -20, life: 1, s: 0.3 });
  }
  g.fires = g.fires.filter(f => f.t > 0);

  // zombies
  const hqx = (HQX + 0.5) * CELL, hqy = (HQY + 0.5) * CELL;
  const ground = g.units.filter(u => !DEF[u.type].fly);
  for (const z of g.zombies) {
    z.hitT -= dt;
    if (z.hp <= 0) continue;
    if (z.stun > 0) { z.stun -= dt; z.atk = z.atkS = null; if (Math.random() < dt * 6) g.fx.push({ k: 'p', x: z.x + rand(-10, 10), y: z.y + rand(-10, 10), vx: 0, vy: -30, life: 0.25, c: '#7fe8ff', s: 3 }); continue; }
    z.wob += dt * 3;
    let tgt = null, td = 280, tr = 16;
    const zIn = inBase(z.x, z.y);
    if (!h.dead) { const d = Math.hypot(h.x - z.x, h.y - z.y); if (d < td && (!inBase(h.x, h.y) || zIn)) { td = d; tgt = h; tr = 16; } }
    for (const u of ground) { const d = Math.hypot(u.x - z.x, u.y - z.y); if (d < td && (!inBase(u.x, u.y) || zIn)) { td = d; tgt = u; tr = DEF[u.type].r; } }
    for (const sd of g.soldiers) { if (sd.inside || sd.hp <= 0) continue; const d = Math.hypot(sd.x - z.x, sd.y - z.y); if (d < td && (!inBase(sd.x, sd.y) || zIn)) { td = d; tgt = sd; tr = 13; } }
    if (tgt && td < z.r + tr) {
      z.ang = Math.atan2(tgt.y - z.y, tgt.x - z.x); z.atk = z.atkS = null;
      if (tgt === h) { h.hp -= z.dps * 1.6 * dt; h.hurtT = 0; if (h.hp <= 0 && !h.dead) heroDown(); }
      else { tgt.hp -= z.dps * 1.6 * dt; tgt.hitT = 0.1; if (tgt.hurtT !== undefined) tgt.hurtT = 0; }
      if (Math.random() < dt * 4) g.fx.push({ k: 'p', x: tgt.x, y: tgt.y, vx: rand(-80, 80), vy: rand(-80, 80), life: 0.3, c: tgt === h ? '#c01818' : '#ffb030', s: 3 });
      continue;
    }
    const tx = tgt ? tgt.x : hqx + z.ox, ty = tgt ? tgt.y : hqy + z.oy;
    const dx = tx - z.x, dy = ty - z.y, d = Math.hypot(dx, dy) || 1;
    const sp = z.sp * (z.hitT > 0 ? 0.55 : 1) * (inPond(z.x, z.y) ? 0.5 : 1) * (blightAt(z.x, z.y) > 0.5 ? 1.3 : 1) * dt;
    const side = Math.sin(z.wob) * 0.25;
    const vx = (dx / d) - (dy / d) * side, vy = (dy / d) + (dx / d) * side;
    moveZombie(z, vx * sp, vy * sp);
    if (z.atk) {
      const f = z.atk;
      f.hp -= z.dps * dt * shieldMul(f.mx, f.my); f.hitT = 0.4;
      z.ang = Math.atan2(f.my - z.y, f.mx - z.x);
      if (f.hp <= 0) {
        f.hp = 0; g.shake = Math.max(g.shake, 5); sfx('wall'); buzz(30);
        for (let i = 0; i < 8; i++) g.fx.push({ k: 'p', x: f.mx + rand(-30, 30), y: f.my + rand(-30, 30), vx: rand(-90, 90), vy: rand(-90, 90), life: 0.5, c: '#8a5a2b', s: 4 });
        g.alerts.push({ x: f.mx, y: f.my, t: 3 });
        if (f.long) say('cmd', 'The wall is breached! Hit Repair or plug the gap!', 'breach' + g.wave);
      }
    } else if (z.atkS) {
      const s = z.atkS;
      s.hp -= z.dps * dt * shieldMul(s.x, s.y); s.hitT = 0.3;
      z.ang = Math.atan2(s.y - z.y, s.x - z.x);
      if (s.hp <= 0 && g.structs.get(ck(s.cx, s.cy)) === s) destroyStruct(s);
    } else z.ang = Math.atan2(vy, vx);
    if (Math.hypot(z.x - hqx, z.y - hqy) < 34) {
      g.base.hp -= z.dmgBase; z.hp = 0;
      g.shake = 12; sfx('base'); buzz(80);
      floatText(hqx, hqy - 40, '-' + z.dmgBase + ' HQ', '#ff4d4d');
      if (z === g.boss) g.boss = null;
    }
  }
  if (g.zombies.some(z => z.atk || z.atkS)) { g.wallT = (g.wallT || 0) - dt; if (g.wallT <= 0) { sfx('wall'); g.wallT = 0.7; } }
  g.zombies = g.zombies.filter(z => z.hp > 0);
  if (g.soldiers.some(sd => sd.hp <= 0)) {
    for (const sd of g.soldiers) if (sd.hp <= 0) { floatText(sd.x, sd.y - 30, 'Soldier down!', '#ff6b6b'); g.decals.push({ x: sd.x, y: sd.y, a: rand(0, 6), s: 0.6, img: 'blood', life: 12 }); buzz(40); }
    g.soldiers = g.soldiers.filter(sd => sd.hp > 0); g.soldiers.forEach((sd, i) => { sd.idx = i; });
  }
  for (const f of g.lwall || []) f.hitT -= dt;
  for (const f of g.fences.values()) { f.hitT -= dt; if (f.tier === 3 && f.hp > 0 && f.hitT < -2) f.hp = Math.min(f.max, f.hp + f.max * FENCE_TIERS[3].regen * dt); }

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
          const atk = z.atk, atkS = z.atkS;
          moveZombie(z, dx * push, dy * push);
          z.atk = atk || z.atk; z.atkS = atkS || z.atkS;
        }
      }
    }
  }

  for (const f of g.fx) {
    if (f.k === 'coinp') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 420 * dt; f.vx *= 0.97; f.life -= dt; }
    else if (f.k === 'p' || f.k === 'smoke' || f.k === 'fog') { f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.92; f.vy *= 0.92; f.life -= dt; f.age = (f.age || 0) + dt; }
    else if (f.k === 'boom' || f.k === 'ring' || f.k === 'star' || f.k === 'pillar') { f.t += dt; if (f.t > (f.k === 'pillar' ? 1.1 : f.k === 'star' ? 0.7 : f.big ? 0.9 : 0.5)) f.life = -1; }
  }
  g.fx = g.fx.filter(f => (f.k === 'p' || f.k === 'smoke' || f.k === 'fog' || f.k === 'coinp') ? f.life > 0 : f.life !== -1);
  if (g.fx.length > 700) g.fx.splice(0, g.fx.length - 700);
  for (const b of g.bolts) b.t -= dt;
  g.bolts = g.bolts.filter(b => b.t > 0);
  for (const t of g.tracers) t.t -= dt;
  g.tracers = g.tracers.filter(t => t.t > 0);
  for (const c of g.coinsFx) { c.t += dt; if (c.t > 0.6 && !c.done) { c.done = true; sfx('coin'); } }
  g.coinsFx = g.coinsFx.filter(c => !c.done);
  for (const d of g.decals) d.life -= dt;
  for (const c of g.corpses) { c.t += dt; if (c.t < 1) c.x += (c.flip ? 1 : -1) * 14 * dt; }
  g.corpses = g.corpses.filter(c => c.t < 2.2);
  for (const st of g.steps) st.life -= dt;
  updateScrap(dt);
  updateCrates(dt);
  updateRescues(dt);
  updateSay(dt);
  g.steps = g.steps.filter(st => st.life > 0);
  g.decals = g.decals.filter(d => d.life > 0);
  for (const t of g.texts) t.t += dt;
  for (const d of g.dmgNums) { d.t += dt; d.y -= 46 * dt; }
  if (g.heroGlow > 0) g.heroGlow = Math.max(0, g.heroGlow - dt * 1.2);
  g.dmgNums = g.dmgNums.filter(d => d.t < 0.7);
  g.texts = g.texts.filter(t => t.t < 1.3);
  for (const a of g.alerts) a.t -= dt;
  g.alerts = g.alerts.filter(a => a.t > 0);

  const vw = W / ZOOM, vh = viewH() / ZOOM;
  const M = 170, cx = clamp(h.x, vw / 2 - M, WW - vw / 2 + M), cy = clamp(h.y, vh / 2 - M, WH - vh / 2 + M);
  g.cam.x += (cx - g.cam.x) * Math.min(1, dt * 6);
  g.cam.y += (cy - g.cam.y) * Math.min(1, dt * 6);

  if (g.base.hp <= 0) levelLost();
}
// guard posts: soldiers rush to wall sections being hit, the rest ring the HQ inside the base
function guardPosts() {
  const n = g.soldiers.length, posts = new Array(n), free = g.soldiers.map(s => s.idx);
  const hqx = (HQX + 0.5) * CELL, hqy = (HQY + 0.5) * CELL;
  for (const sd of g.soldiers) sd.bunker = null;
  for (const b of g.structs.values()) {
    if (b.type !== 'bunker') continue;
    for (let k = 0; k < bunkerCap(b) && free.length; k++) {
      let bi = 0, bd = Infinity;
      free.forEach((idx, j) => { const sd = g.soldiers[idx], dd = Math.hypot(sd.x - b.x, sd.y - b.y); if (dd < bd) { bd = dd; bi = j; } });
      const idx = free.splice(bi, 1)[0];
      posts[idx] = [b.x, b.y]; g.soldiers[idx].bunker = b;
    }
  }
  const hot = [...g.fences.values(), ...(g.lwall || [])].filter(f => f.hitT > -2).sort((a, b) => a.hp / a.max - b.hp / b.max);
  for (const f of hot) {
    if (!free.length) break;
    let ix = f.mx, iy = f.my;
    if (f.long) iy += 40; else if (f.horiz) iy += inBase(f.mx, f.my - 20) ? -34 : 34; else ix += inBase(f.mx - 20, f.my) ? -34 : 34;
    for (const side of [-16, 16]) {
      if (!free.length) break;
      let bi = 0, bd = Infinity;
      free.forEach((idx, k) => { const s = g.soldiers[idx], dd = Math.hypot(s.x - ix, s.y - iy); if (dd < bd) { bd = dd; bi = k; } });
      const idx = free.splice(bi, 1)[0];
      posts[idx] = f.horiz ? [ix + side, iy] : [ix, iy + side];
    }
  }
  free.forEach((idx, k) => {
    const a = (k / Math.max(1, free.length)) * Math.PI * 2 + 0.5;
    let px = hqx + Math.cos(a) * 95, py = hqy + 40 + Math.sin(a) * 80;
    for (let i = 0; i < 10 && !inBase(px, py); i++) { px += (hqx - px) * 0.25; py += (hqy - py) * 0.25; }
    posts[idx] = [px, py];
  });
  return posts;
}
const squadRect = () => ({ x: W - 148, y: H - BAR_H - 232, w: 134, h: 40 });
function heroDown() {
  const h = g.hero;
  h.dead = true; h.respawnT = 5; h.hp = 0;
  for (let i = 0; i < g.carry; i++) { const x = h.x + rand(-40, 40), y = h.y + rand(-30, 30); g.scrap.push({ x, y, sx: x, sy: y, t: 0, kind: 3 }); }
  if (g.carry) floatText(h.x, h.y - 40, 'Dropped ' + g.carry + ' coins!', '#ff6b6b');
  g.carry = 0;
  g.shake = 14; buzz([100, 60, 200]); sfx('base');
  explode(h.x, h.y, 0, 60, null, { visual: true });
  g.banner = { text: "YOU'RE DOWN!", sub: 'Back at the HQ in 5 seconds', t: 2.5 };
}

// ---------- characters drawn in code (3/4 view, sheet style) ----------
// Each type is painted once into 6 walk frames (64x84, feet at 32,80, facing right) plus white hit frames.
const CH_W = 64, CH_H = 84, CH_FY = 80, CH_FRAMES = 6;
const CHAR = {};
const CHAR_STYLE = {
  hero:     { human: true, skin: '#e8b48a', shirt: '#2f6fb0', trim: '#e0b040', pants: '#2a3142', boots: '#141820', helmet: '#24528c', visor: '#7fe8ff' },
  soldier1: { human: true, skin: '#d8a27a', shirt: '#4f6e3a', trim: '#c9b26a', pants: '#3a4630', boots: '#1a1d14', helmet: '#3f5a2e', visor: '#ffe27a' },
  soldier2: { human: true, skin: '#a8714c', shirt: '#7d6a4a', trim: '#e0c890', pants: '#4a3f2c', boots: '#1d1812', helmet: '#6b5a3c', visor: '#ffe27a' },
  soldier3: { human: true, skin: '#e8c09a', shirt: '#55606e', trim: '#3fd0ff', pants: '#2e343c', boots: '#14181c', helmet: '#404852', visor: '#7fe8ff' },
  soldier4: { human: true, skin: '#c48a66', shirt: '#2e7a78', trim: '#9fe8ff', pants: '#24403f', boots: '#121a1a', helmet: '#2a5f5d', visor: '#ffe27a' },
  engineer: { human: true, skin: '#e0a882', shirt: '#e07a1f', trim: '#ffd25a', pants: '#3a4252', boots: '#1a1d22', helmet: '#ffcc33', visor: null, hardhat: true },
  walker:   { skin: '#8fb06a', shirt: '#4f5f80', pants: '#3e3a34', eyes: '#ff5a3a', bulk: 1 },
  runner:   { skin: '#b6be7a', shirt: '#8a3030', pants: '#2e2a28', eyes: '#ffd23a', bulk: 0.85, lean: 0.45 },
  brute:    { skin: '#6f8f4c', shirt: null, pants: '#3b2f40', eyes: '#ff3a3a', bulk: 1.45, veins: '#5a2a70' },
  spitter:  { skin: '#a58cc4', shirt: '#3f3550', pants: '#2a2535', eyes: '#b6ff5a', bulk: 1, sacs: '#9cff5a' },
  boss:     { skin: '#7a5a8a', shirt: null, pants: '#2a1d30', eyes: '#ff2a2a', bulk: 1.7, veins: '#c03a3a', armor: '#4a5568' },
};
function paintChar(st, ph, x) {
  const sw = Math.sin(ph), sw2 = Math.sin(ph + Math.PI), bob = Math.abs(Math.cos(ph)) * 2;
  const b = st.bulk || 1, human = st.human;
  x.save(); x.lineCap = 'round'; x.lineJoin = 'round';
  x.translate(32, CH_FY - bob);
  const lean = human ? 0.05 : (st.lean || 0.25);
  // legs (back leg darker)
  const leg = (a, col) => {
    x.save(); x.translate(0, -28); x.rotate(a);
    x.strokeStyle = col; x.lineWidth = (human ? 10 : 8) * Math.min(1.25, b); x.beginPath(); x.moveTo(0, 0); x.lineTo(0, 24); x.stroke();
    x.fillStyle = st.boots || '#2a2520'; x.beginPath(); x.ellipse(3, 26, 6 * Math.min(1.2, b), 3.5, 0, 0, 6.283); x.fill();
    x.restore();
  };
  leg(sw2 * 0.5, shade(st.pants, -25)); leg(sw * 0.5, st.pants);
  x.rotate(lean);
  // torso
  const tw = (human ? 25 : 20) * b, th = 26 * Math.min(1.15, b);
  x.fillStyle = st.shirt || st.skin;
  rr(x, -tw / 2, -28 - th, tw, th, 7 * b); x.fill();
  x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 1.5; x.stroke();
  if (human) {
    x.fillStyle = shade(st.shirt, 25); rr(x, -tw / 2 + 3, -28 - th + 4, tw - 6, 9, 3); x.fill();     // chest plate
    x.fillStyle = st.trim; x.fillRect(-tw / 2, -32, tw, 3);                                            // belt
    x.fillStyle = shade(st.shirt, -20); x.beginPath(); x.ellipse(-tw / 2 + 2, -28 - th + 6, 6, 5, 0, 0, 6.283); x.fill();  // shoulder pad (back)
  } else {
    if (st.shirt) { x.fillStyle = st.skin; x.beginPath(); x.moveTo(-tw / 2, -30); for (let i = 0; i <= 5; i++) x.lineTo(-tw / 2 + i * tw / 5, -30 - (i % 2 ? 7 : 2)); x.lineTo(tw / 2, -30); x.closePath(); x.fill(); }  // torn hem
    if (st.veins) { x.strokeStyle = st.veins; x.lineWidth = 1.5; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(-tw / 3 + i * 5, -30 - th + 6); x.lineTo(-tw / 3 + i * 5 + 3, -36); x.stroke(); } }
    if (st.armor) { x.fillStyle = st.armor; rr(x, -tw / 2 - 2, -28 - th - 2, tw + 4, 12, 4); x.fill(); for (let i = 0; i < 3; i++) { x.fillStyle = '#c8ccd2'; x.beginPath(); x.moveTo(-tw / 3 + i * tw / 3, -28 - th - 2); x.lineTo(-tw / 3 + i * tw / 3 + 4, -28 - th - 12); x.lineTo(-tw / 3 + i * tw / 3 + 8, -28 - th - 2); x.fill(); } }
    if (st.sacs) { for (const [sx, sy, r] of [[-tw / 2 - 2, -40, 6], [-tw / 2 + 2, -50, 5]]) { x.fillStyle = st.sacs; x.globalAlpha = 0.85; x.beginPath(); x.arc(sx, sy, r, 0, 6.283); x.fill(); x.globalAlpha = 1; x.fillStyle = '#eaffc8'; x.beginPath(); x.arc(sx - 1.5, sy - 1.5, r * 0.35, 0, 6.283); x.fill(); } }
    // zombie arms reach forward, swinging out of step
    for (const [k, col] of [[sw2, shade(st.skin, -25)], [sw, st.skin]]) {
      x.strokeStyle = col; x.lineWidth = 6 * b; x.beginPath(); x.moveTo(tw / 2 - 4, -28 - th + 8); x.lineTo(tw / 2 + 14 * b, -28 - th + 10 + k * 4); x.stroke();
      x.fillStyle = col; x.beginPath(); x.arc(tw / 2 + 15 * b, -28 - th + 10 + k * 4, 3.5 * b, 0, 6.283); x.fill();
    }
  }
  // head
  const hx = human ? 1 : 5 * b, hy = -28 - th - 8 * Math.min(1.2, b), hr = 9 * Math.min(1.25, b);
  x.fillStyle = st.skin; x.beginPath(); x.arc(hx, hy, hr, 0, 6.283); x.fill();
  x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 1.5; x.stroke();
  if (human) {
    x.fillStyle = st.helmet; x.beginPath(); x.arc(hx, hy - 1, hr + 1.5, Math.PI * 1.02, Math.PI * 1.98); x.lineTo(hx + hr + 1.5, hy + 1); x.lineTo(hx - hr - 1.5, hy + 1); x.closePath(); x.fill();
    if (st.hardhat) { x.fillRect(hx - hr - 4, hy - 1, (hr + 4) * 2, 3); }
    if (st.visor) { x.fillStyle = st.visor; rr(x, hx + 1, hy - 1, hr - 1, 4, 2); x.fill(); }
    else { x.fillStyle = '#2a2a2a'; x.beginPath(); x.arc(hx + 5, hy + 2, 1.5, 0, 6.283); x.fill(); }
  } else {
    x.fillStyle = 'rgba(0,0,0,0.55)'; x.beginPath(); x.ellipse(hx + hr * 0.45, hy + hr * 0.45, hr * 0.35, hr * 0.2, 0, 0, 6.283); x.fill();   // mouth
    x.fillStyle = st.eyes; x.shadowColor = st.eyes; x.shadowBlur = 6;
    x.beginPath(); x.arc(hx + hr * 0.45, hy - hr * 0.15, hr * 0.18, 0, 6.283); x.arc(hx + hr * 0.05, hy - hr * 0.15, hr * 0.15, 0, 6.283); x.fill();
    x.shadowBlur = 0;
  }
  x.restore();
}
function rr(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16), c = v => Math.max(0, Math.min(255, v + amt));
  return 'rgb(' + c(n >> 16) + ',' + c((n >> 8) & 255) + ',' + c(n & 255) + ')';
}
function buildChars() {
  for (const [k, st] of Object.entries(CHAR_STYLE)) {
    const frames = [], hit = [];
    for (let f = 0; f < CH_FRAMES; f++) {
      const c = document.createElement('canvas'); c.width = CH_W * 2; c.height = CH_H * 2;
      const x = c.getContext('2d'); x.scale(2, 2); paintChar(st, f / CH_FRAMES * Math.PI * 2, x);
      frames.push(c); hit.push(tinted(c, '#ffffff', 0.7));
    }
    CHAR[k] = { frames, hit };
  }
}
// feet at (x, fy); w = drawn width of the 64px frame in world units
// walking sprite sheets (from the Gemini sheet): 4 rows = SE, SW, NE, NW; 4 frames each; 80x104 cells, feet near the bottom
const GM = {};
for (const k of ['crawler', 'nest', 'bus', 'star', 'fog', 'flag_blue', 'target', 'dust', 'steps']) { const im = new Image(); im.src = artSrc('gm_' + k); GM[k] = im; }
const gmOk = k => GM[k] && GM[k].complete && GM[k].naturalWidth;
// draw a Gemini sprite with its bottom-centre at (x, fy), w wide
function drawGm(k, x, fy, w, flip, alpha) {
  if (!gmOk(k)) return;
  const im = GM[k], h = w * im.naturalHeight / im.naturalWidth;
  ctx.save(); if (alpha != null) ctx.globalAlpha *= alpha; ctx.translate(x, fy); if (flip) ctx.scale(-1, 1);
  ctx.drawImage(im, -w / 2, -h, w, h); ctx.restore();
}
const CHSHEET_TYPES = ['walker', 'runner', 'brute', 'spitter', 'boss', 'hero', 'soldier1', 'soldier2', 'soldier3', 'soldier4'];
const CHSHEET = {};
for (const k of CHSHEET_TYPES) { const im = new Image(); im.src = artSrc('ch_' + k); CHSHEET[k] = { img: im, hit: null }; }
function drawChar(k, x, fy, w, frame, ang, hit) {
  const sh = CHSHEET[k];
  if (sh && sh.img.complete && sh.img.naturalWidth) {
    if (hit && !sh.hit) sh.hit = tinted(sh.img, k === 'boss' ? '#ff1a1a' : '#ffffff', k === 'boss' ? 0.55 : 0.65);
    const ca = Math.cos(ang), sa = Math.sin(ang), row = (sa < -0.25 ? 2 : 0) + (ca < 0 ? 1 : 0);
    const sc = w / 46 * 0.62, dw = 80 * sc, dh = 104 * sc, col = ((frame % 4) + 4) % 4;
    ctx.drawImage(hit ? sh.hit : sh.img, col * 80, row * 104, 80, 104, x - dw / 2, fy - dh + 5 * sc, dw, dh);
    return { x: x + ca * dw * 0.42, y: fy - dh * 0.5 + sa * dh * 0.1, h: dh };
  }
  const flip = Math.cos(ang) < 0;
  const c = CHAR[k]; if (!c) return;
  const img = (hit ? c.hit : c.frames)[((frame % CH_FRAMES) + CH_FRAMES) % CH_FRAMES], h = w * CH_H / CH_W;
  ctx.save(); ctx.translate(x, fy); if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -w * 32 / CH_W, -h * CH_FY / CH_H, w, h);
  ctx.restore();
}
// gun held by a person: from the shoulder toward the aim; returns the muzzle point
function drawGun(x, fy, w, ang, kind, flash, sleeve) {
  const s = w / 64, sx = x + Math.cos(ang) * 4 * s, sy = fy - 50 * s;
  const L = (kind === 'heavy' ? 30 : 24) * s, ca = Math.cos(ang), sa = Math.sin(ang) * 0.75;
  const ex = sx + ca * L, ey = sy + sa * L;
  ctx.save(); ctx.lineCap = 'round';
  ctx.strokeStyle = sleeve || '#2f3748'; ctx.lineWidth = 6 * s;
  ctx.beginPath(); ctx.moveTo(x - 6 * s, sy + 2 * s); ctx.lineTo(sx + ca * L * 0.45, sy + sa * L * 0.45); ctx.moveTo(x + 6 * s, sy + 2 * s); ctx.lineTo(sx + ca * 4 * s, sy + sa * 4 * s); ctx.stroke();
  ctx.strokeStyle = '#141820'; ctx.lineWidth = (kind === 'heavy' ? 8 : 6) * s; ctx.beginPath(); ctx.moveTo(sx - ca * 6 * s, sy - sa * 6 * s); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.strokeStyle = '#4f5b72'; ctx.lineWidth = (kind === 'heavy' ? 5 : 3.5) * s; ctx.beginPath(); ctx.moveTo(sx - ca * 4 * s, sy - sa * 4 * s); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.fillStyle = kind === 'heavy' ? '#ffcc33' : '#3fd0ff'; ctx.beginPath(); ctx.arc(ex, ey, 2.2 * s, 0, 6.283); ctx.fill();
  ctx.restore();
  if (flash) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(ex + ca * 4 * s, ey + sa * 4 * s, 7 * s + Math.random() * 3 * s, 'rgba(255,220,120,0.9)'); ctx.restore(); }
  return { x: ex, y: ey };
}
// one floor of the HQ (floor 2 workshop, 3 quarters, 4 command deck); its bottom sits at y = by
function drawHQFloor(f, by, pulse) {
  const off = f % 2 ? 4 : -4, w = 54, h = 32, x0 = -w / 2 + off, y0 = by - h;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x0 + 3, by - 2, w, 4);
  const wall = ctx.createLinearGradient(x0, 0, x0 + w, 0); wall.addColorStop(0, '#9aa3ad'); wall.addColorStop(0.5, '#d8dde2'); wall.addColorStop(1, '#8a939c');
  ctx.fillStyle = wall; rr(ctx, x0, y0, w, h, 5); ctx.fill(); ctx.strokeStyle = '#3a4356'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#5fa8a0'; ctx.fillRect(x0, by - 5, w, 4);                       // teal trim
  // the window, lit warm from inside
  const wx = x0 + 5, wy = y0 + 5, ww = w - 10, wh = h - 13;
  const glow = ctx.createLinearGradient(0, wy, 0, wy + wh); glow.addColorStop(0, f === 4 ? '#204a66' : '#ffcf8a'); glow.addColorStop(1, f === 4 ? '#0f2433' : '#b0703a');
  ctx.fillStyle = glow; ctx.fillRect(wx, wy, ww, wh);
  ctx.save(); ctx.beginPath(); ctx.rect(wx, wy, ww, wh); ctx.clip();
  if (f === 2) {        // workshop: robot arms over a bench
    ctx.fillStyle = '#6b6f76'; ctx.fillRect(wx, wy + wh - 5, ww, 5);
    for (const ax of [wx + 10, wx + ww - 12]) {
      const sw = Math.sin(g.time * 3 + ax) * 0.5;
      ctx.strokeStyle = '#e0a020'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(ax, wy + wh - 5); ctx.lineTo(ax + 3, wy + 7); ctx.lineTo(ax + 3 + Math.cos(sw) * 7, wy + 7 + Math.sin(sw) * 6 + 4); ctx.stroke();
    }
    if (Math.sin(g.time * 9) > 0.7) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(wx + ww / 2, wy + wh - 7, 2, 0, 6.283); ctx.fill(); }
  } else if (f === 3) { // quarters: bed, lamp, plant
    ctx.fillStyle = '#8a5a3a'; ctx.fillRect(wx + 4, wy + wh - 7, 18, 5); ctx.fillStyle = '#e8e0d0'; ctx.fillRect(wx + 4, wy + wh - 9, 18, 3);
    ctx.fillStyle = '#fff2b0'; ctx.beginPath(); ctx.arc(wx + ww - 14, wy + 6, 3, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#3e8a3e'; ctx.beginPath(); ctx.arc(wx + ww - 6, wy + wh - 8, 4, 0, 6.283); ctx.fill(); ctx.fillStyle = '#8a4a2a'; ctx.fillRect(wx + ww - 8, wy + wh - 5, 4, 5);
  } else {              // command deck: glowing screens
    for (let i = 0; i < 3; i++) { ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.4 * Math.sin(g.time * 2 + i)) + ')'; ctx.fillRect(wx + 4 + i * 12, wy + 4, 9, 7); }
    ctx.fillStyle = '#ff4d4d'; ctx.fillRect(wx + ww - 8, wy + 5, 3, 3);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(40,46,56,0.8)'; ctx.lineWidth = 1.5; ctx.strokeRect(wx, wy, ww, wh);
  for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo(wx + ww * i / 3, wy); ctx.lineTo(wx + ww * i / 3, wy + wh); ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(wx + 2, wy + 1, ww * 0.3, 2);   // glass shine
}
// roof sign on the Command Deck: a neon wrench over a banner
function drawHQSign(pulse) {
  ctx.strokeStyle = '#2a3142'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-18, -72); ctx.lineTo(-18, -96); ctx.moveTo(18, -72); ctx.lineTo(18, -96); ctx.stroke();
  ctx.save(); ctx.translate(0, -104); ctx.rotate(-0.5);
  ctx.strokeStyle = 'rgba(255,190,90,' + (0.6 + 0.4 * pulse) + ')'; ctx.shadowColor = '#ffb040'; ctx.shadowBlur = 8; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(10, 0); ctx.stroke(); ctx.beginPath(); ctx.arc(14, 0, 5, -2.3, 2.3); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.restore();
  ctx.fillStyle = '#2c4a7a'; rr(ctx, -30, -98, 60, 14, 3); ctx.fill(); ctx.strokeStyle = '#d8dde2'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 9px system-ui'; ctx.textAlign = 'center'; ctx.fillText('LAST GATE', 0, -88);
}
// one piece of scrap: a crate, a gear or a plate (kind 0-2), centred at x, y
function drawScrapPiece(x, y, kind, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(1, 7, 8, 3, 0, 0, 6.283); ctx.fill();
  if (kind === 3) {
    ctx.fillStyle = '#b07a10'; ctx.beginPath(); ctx.ellipse(0, 1.5, 8, 5, 0, 0, 6.283); ctx.fill();
    const gr = ctx.createLinearGradient(-8, -5, 8, 4); gr.addColorStop(0, '#fff2a0'); gr.addColorStop(0.5, '#ffcc33'); gr.addColorStop(1, '#d99a1a');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(0, -1, 8, 5, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#a86a00'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(0, -1, 5, 3, 0, 0, 6.283); ctx.stroke();
  }
  else if (kind === 0) { ctx.fillStyle = '#a0673a'; ctx.fillRect(-7, -6, 14, 11); ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 1.5; ctx.strokeRect(-7, -6, 14, 11); ctx.beginPath(); ctx.moveTo(-7, -6); ctx.lineTo(7, 5); ctx.stroke(); }
  else if (kind === 1) { ctx.fillStyle = '#9aa6b2'; ctx.beginPath(); for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, r = i % 2 ? 8 : 6; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.8); } ctx.fill(); ctx.fillStyle = '#4a5568'; ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, 6.283); ctx.fill(); }
  else { ctx.fillStyle = '#6f7a86'; ctx.beginPath(); ctx.moveTo(-8, 3); ctx.lineTo(-3, -6); ctx.lineTo(8, -3); ctx.lineTo(5, 5); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#ffcc33'; ctx.fillRect(-2, -2, 3, 3); }
  ctx.restore();
}
// a wobbly stack of scrap on someone's back
function drawCarryStack(x, fy, n, facingLeft, cap) {
  if (n <= 0) return;
  const shown = Math.min(n, 24), bx = x + (facingLeft ? 12 : -12), sway = Math.sin(g.time * 5) * 0.5;
  for (let i = 0; i < shown; i++) drawScrapPiece(bx + sway * i * 0.4, fy - 28 - i * 4, 3, 0.9);
  ctx.fillStyle = cap && n >= cap ? '#ff6b6b' : '#ffcc33'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(n + (cap ? '/' + cap : ''), bx, fy - 40 - shown * 4);
}
// Command Center (HQ), drawn in the same steel-and-gold style as the coded towers
function drawHQ() {
  const x = (HQX + 0.5) * CELL, fy = (HQY + 1) * CELL - 6, pulse = 0.6 + 0.4 * Math.sin(g.time * 3);
  ctx.save(); ctx.translate(x, fy); ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(6, -6, 46, 18, 0, 0, 6.283); ctx.fill();
  octagon(0, -10, 42, 18); ctx.fillStyle = '#1c2230'; ctx.fill();
  ctx.fillStyle = '#2a3142'; ctx.fillRect(-40, -26, 80, 16);
  octagon(0, -26, 42, 18); const top = ctx.createLinearGradient(0, -44, 0, -8); top.addColorStop(0, '#7a869e'); top.addColorStop(1, '#3a4356'); ctx.fillStyle = top; ctx.fill();
  ctx.strokeStyle = '#d9a93a'; ctx.lineWidth = 2; ctx.stroke();
  // main building block
  const wall = ctx.createLinearGradient(-26, 0, 26, 0); wall.addColorStop(0, '#3a4356'); wall.addColorStop(0.5, '#6b7790'); wall.addColorStop(1, '#2f3748');
  ctx.fillStyle = wall; rr(ctx, -26, -70, 52, 46, 6); ctx.fill(); ctx.strokeStyle = '#141820'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#1c2230'; rr(ctx, -10, -42, 20, 18, 3); ctx.fill();                       // door
  ctx.fillStyle = 'rgba(63,208,255,' + pulse + ')'; ctx.fillRect(-8, -40, 16, 3);
  for (const wx of [-20, 12]) { ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.5 * pulse) + ')'; ctx.fillRect(wx, -62, 8, 10); }
  ctx.fillStyle = '#e0b040'; ctx.fillRect(-26, -72, 52, 4);
  let fTop = -72;
  for (let f = 2; f <= hqLvl(); f++) { drawHQFloor(f, fTop, pulse); fTop -= 34; }
  ctx.translate(0, fTop + 72);
  if (hqLvl() >= 4) drawHQSign(pulse);
  // dome + antenna + flag
  ctx.fillStyle = '#4a5568'; ctx.beginPath(); ctx.ellipse(0, -72, 18, 9, 0, Math.PI, 0); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(0, -76, 6 + pulse * 3, 'rgba(63,208,255,0.5)'); ctx.restore();
  ctx.strokeStyle = '#2a3142'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(14, -74); ctx.lineTo(14, -112); ctx.stroke();
  ctx.fillStyle = '#ff4d4d'; ctx.beginPath(); ctx.moveTo(14, -112); ctx.lineTo(38 + Math.sin(g.time * 5) * 3, -106); ctx.lineTo(14, -98); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 34, fy + 4, 68, 5);
  ctx.fillStyle = '#3fd0ff'; ctx.fillRect(x - 34, fy + 4, 68 * (g.base.hp / g.base.max), 5);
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
  const rx = (HQX + 0.5) * CELL - 32, ry = (HQY + 0.5) * CELL - 32;
  for (let y = 0; y < WH; y += 64) b.drawImage(IMG.k_tileSand_roadNorth, rx, y);
  for (let x = 0; x < WW; x += 64) b.drawImage(IMG.k_tileSand_roadEast, x, ry);
  for (const p of PONDS) {
    b.fillStyle = '#6b5a3a'; b.beginPath(); b.ellipse(p.x, p.y, p.rx + 10, p.ry + 9, 0, 0, 6.283); b.fill();
    const gr = b.createRadialGradient(p.x - p.rx * 0.3, p.y - p.ry * 0.3, 5, p.x, p.y, p.rx);
    gr.addColorStop(0, '#5ec8f0'); gr.addColorStop(1, '#1f6fa8');
    b.fillStyle = gr; b.beginPath(); b.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, 6.283); b.fill();
    b.strokeStyle = 'rgba(255,255,255,0.35)'; b.lineWidth = 2;
    for (let i = 0; i < 4; i++) { b.beginPath(); b.ellipse(p.x + (R() - 0.5) * p.rx, p.y + (R() - 0.5) * p.ry, 14, 4, 0, 0, Math.PI); b.stroke(); }
    const pa = ART.tr_pond;
    if (pa && pa.img) { const k = 192 / 256, bx = pa.box; b.drawImage(pa.img, bx[0] * k, bx[1] * k, (bx[2] - bx[0]) * k, (bx[3] - bx[1]) * k, p.x - p.rx * 1.18, p.y - p.ry * 1.22, p.rx * 2.36, p.ry * 2.44); }
  }
  const clear = (x, y) => (Math.abs(x - (HQX + 0.5) * CELL) < 420 && Math.abs(y - (HQY + 0.5) * CELL) < 480) || inPond(x, y) || Math.abs(x - rx - 32) < 60 || Math.abs(y - ry - 32) < 60;
  const scenery = [['tr_tree', 150], ['tr_trees', 175], ['tr_rocks', 110], ['tr_bushes', 125], ['tr_mountain', 200], ['tr_grass', 95], ['tr_tree', 140], ['tr_bushes', 110]];
  const spots = [];
  for (let i = 0; i < 95; i++) { const x = R() * WW, y = R() * WH; if (!clear(x, y)) spots.push([x, y, Math.floor(R() * scenery.length), 0.75 + R() * 0.5]); }
  spots.sort((p, q) => p[1] - q[1]);
  for (const [x, y, i, sc] of spots) {
    const [k, w] = scenery[i], a = ART[k]; if (!a || !a.img) continue;
    const ww = w * sc, s2 = ww / 256;
    b.fillStyle = 'rgba(0,0,0,0.18)'; b.beginPath(); b.ellipse(x + 4, y - 4, ww * 0.28, ww * 0.08, 0, 0, 6.283); b.fill();
    b.drawImage(a.img, x - a.origin[0] * s2, y - a.origin[1] * s2, ww, ww);
  }
  const grd = b.createRadialGradient(WW / 2, WH / 2, WH * 0.3, WW / 2, WH / 2, WH * 0.75);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.45)');
  b.fillStyle = grd; b.fillRect(0, 0, WW, WH);
}

function drawRot(img, x, y, ang, s = 1, ox = 0.5, oy = 0.5) {
  if (!img) return;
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
function circle(x, y, r, fill, stroke, lw = 2) {
  ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, 6.283);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function hpBar(x, y, w, f) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - w / 2, y, w, 5);
  ctx.fillStyle = f > 0.5 ? '#4cd964' : f > 0.25 ? '#ffcc33' : '#ff4d4d'; ctx.fillRect(x - w / 2, y, w * Math.max(0, f), 5);
}
const worldToScreen = (x, y) => ({ x: (x - g.cam.x) * ZOOM + W / 2, y: (y - g.cam.y) * ZOOM + HUD_H + viewH() / 2 });
const screenToWorld = (x, y) => ({ x: (x - W / 2) / ZOOM + g.cam.x, y: (y - HUD_H - viewH() / 2) / ZOOM + g.cam.y });

// solid / reinforced steel wall in the sheet's style: plated front face, light cap, rivets
function drawLongWall(f) {
  const x = f.x1, y = f.y1, frac = Math.max(0, f.hp / f.max), shake = f.hitT > 0 ? Math.sin(g.time * 40) * 1.5 : 0;
  if (f.hp <= 0) {   // smashed section: slabs on the ground
    const R = rng(f.cx * 31 + 7);
    for (let i = 0; i < 4; i++) { ctx.save(); ctx.translate(x + 12 + R() * 56, y - 4 + R() * 14); ctx.rotate(R() * 1.2 - 0.6); ctx.fillStyle = i % 2 ? '#6a737d' : '#8e98a3'; ctx.fillRect(-12, -5, 24, 10); ctx.strokeStyle = '#3d444c'; ctx.lineWidth = 1; ctx.strokeRect(-12, -5, 24, 10); ctx.restore(); }
    return;
  }
  const H = f.socket ? 64 : 50;
  ctx.save(); ctx.translate(shake, 0);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 4, y + 2, CELL, 12);
  const face = ctx.createLinearGradient(0, y - H * 0.55, 0, y + 6);
  face.addColorStop(0, frac > 0.4 ? '#7d8794' : '#7a706a'); face.addColorStop(1, frac > 0.4 ? '#3f4752' : '#4a403a');
  ctx.fillStyle = face; ctx.fillRect(x - 1, y - H * 0.55, CELL + 2, H * 0.55 + 6);
  ctx.fillStyle = f.socket ? '#4a5664' : '#a7b1bc'; ctx.fillRect(x - 1, y - H, CELL + 2, H * 0.45);
  ctx.strokeStyle = '#262c33'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 1, y - H, CELL + 2, H + 6);
  ctx.beginPath(); ctx.moveTo(x - 1, y - H * 0.55); ctx.lineTo(x + CELL + 1, y - H * 0.55); ctx.stroke();
  // blue armour panels like a sci-fi bulkhead
  ctx.fillStyle = 'rgba(60,120,200,0.55)'; ctx.fillRect(x + 8, y - H * 0.45, 26, H * 0.38); ctx.fillRect(x + 46, y - H * 0.45, 26, H * 0.38);
  for (const px of [x + 4, x + 40, x + 76]) circle(px, y - H * 0.5, 2, '#e9c86a');
  if (f.socket) { ctx.fillStyle = hazardPat || '#e0b030'; ctx.fillRect(x + 6, y - H + 4, CELL - 12, 6); }
  if (frac < 0.6) {
    ctx.strokeStyle = 'rgba(20,20,20,0.75)'; ctx.lineWidth = 1.5; const R = rng(f.cx * 13 + 3);
    for (let i = 0; i < (frac < 0.3 ? 4 : 2); i++) { let cx = x + 10 + R() * 60, cy = y - H + 6; ctx.beginPath(); ctx.moveTo(cx, cy); for (let j = 0; j < 4; j++) { cx += R() * 14 - 7; cy += H / 5; ctx.lineTo(cx, cy); } ctx.stroke(); }
  }
  ctx.restore();
  if (frac < 1) hpBar(f.mx, y - H - 10, 56, frac);
}
function drawSteelWall(f) {
  const frac = Math.max(0, f.hp / f.max), t3 = f.tier === 3, shake = f.hitT > 0 ? Math.sin(g.time * 40) * 1.2 : 0;
  const plate = ctx.createLinearGradient(0, -16, 0, 6);
  plate.addColorStop(0, frac > 0.4 ? '#aeb7c1' : '#8e8a86'); plate.addColorStop(1, frac > 0.4 ? '#6a737d' : '#5a524c');
  const pulse = 0.55 + 0.45 * Math.sin(g.time * 4);
  ctx.save(); ctx.translate(shake, 0);
  if (f.horiz) {
    const x = f.x1, y = f.y1;
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x + 3, y + 4, CELL, 8);
    ctx.save(); ctx.translate(0, y); ctx.fillStyle = plate; ctx.fillRect(x - 1, -16, CELL + 2, 22); ctx.restore();
    ctx.fillStyle = '#d3d9df'; ctx.fillRect(x - 1, y - 28, CELL + 2, 12);
    ctx.strokeStyle = '#3d444c'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 1, y - 28, CELL + 2, 34);
    ctx.beginPath(); ctx.moveTo(x - 1, y - 16); ctx.lineTo(x + CELL + 1, y - 16); ctx.stroke();
    for (let i = 0; i <= 4; i++) {
      const px = x + i * 20;
      ctx.strokeStyle = 'rgba(40,46,52,0.8)'; ctx.beginPath(); ctx.moveTo(px, y - 16); ctx.lineTo(px, y + 6); ctx.stroke();
      if (i < 4) for (const ry of [-12, 2]) circle(px + 10, y + ry, 1.6, '#e9c86a');
    }
    if (t3) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.4 * pulse) + ')'; ctx.fillRect(x + 2, y - 7, CELL - 4, 4); ctx.fillRect(x, y - 28, CELL, 2); ctx.restore(); }
  } else {
    const x = f.x1, y = f.y1;
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x + 4, y - 10, 10, CELL + 14);
    ctx.fillStyle = '#7b848e'; ctx.fillRect(x + 6, y - 16, 6, CELL + 2);
    ctx.fillStyle = '#d3d9df'; ctx.fillRect(x - 6, y - 28, 12, CELL + 12);
    ctx.save(); ctx.translate(0, y + CELL); ctx.fillStyle = plate; ctx.fillRect(x - 6, -16, 12, 22); ctx.restore();
    ctx.strokeStyle = '#3d444c'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 6, y - 28, 12, CELL + 34);
    for (let i = 0; i <= 4; i++) { ctx.strokeStyle = 'rgba(40,46,52,0.55)'; ctx.beginPath(); ctx.moveTo(x - 6, y - 28 + i * 20); ctx.lineTo(x + 6, y - 28 + i * 20); ctx.stroke(); if (i < 4) circle(x, y - 18 + i * 20, 1.6, '#e9c86a'); }
    if (t3) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.4 * pulse) + ')'; ctx.fillRect(x - 1.5, y - 24, 3, CELL + 4); ctx.restore(); }
  }
  if (frac < 0.5) {
    ctx.strokeStyle = 'rgba(30,30,30,0.7)'; ctx.lineWidth = 1.5; const R = rng(Math.floor(f.x1 * 7 + f.y1));
    for (let i = 0; i < (frac < 0.25 ? 6 : 3); i++) { const cx = f.horiz ? f.x1 + R() * CELL : f.x1 + (R() - 0.5) * 10, cy = f.horiz ? f.y1 - 20 + R() * 22 : f.y1 - 20 + R() * CELL; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R() * 10 - 5, cy + R() * 10 - 5); ctx.lineTo(cx + R() * 14 - 7, cy + R() * 14 - 7); ctx.stroke(); }
  }
  ctx.restore();
  if (frac < 1) hpBar(f.mx, (f.horiz ? f.my : f.my) - 40, 36, frac);
}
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
    circle(x + 3, y + 4, 6.5, 'rgba(0,0,0,0.3)');
    circle(x, y, 6.5, frac > 0.5 ? '#7a4a22' : '#6a3a1a');
    circle(x, y - 1, 4.5, frac > 0.5 ? '#c99256' : '#a8743f');
    circle(x, y - 1, 2.2, null, 'rgba(90,50,20,0.6)', 1);
  }
  if (frac < 1) hpBar(f.mx, f.my - 14, 32, frac);
}

// --- the player's sheet art, drawn in 3/4 view (towers, buildings, units, aircraft, effects) ---
const LOOK = {
  gun: { k: 'tower_gun', face: -1, w: 150 }, gatling: { k: 'tower_gatling', face: -1, w: 150 }, missile: { k: 'tower_missile', face: 1, w: 150 },
  laser: { k: 'tower_laser', face: 1, w: 150 }, tesla: { k: 'tower_tesla', face: 1, w: 150 }, cannon: { k: 'tower_cannon', face: 1, w: 150 },
  mortar: { k: 'tower_mortar', face: 1, w: 150 }, sniper: { k: 'tower_sniper', face: 1, w: 150 },
  wall: { k: 'struct_wall', face: 0, w: 150 }, gate: { k: 'struct_gate', face: 0, w: 150 }, bunker: { k: 'struct_bunker', face: 1, w: 150 },
  shield: { k: 'struct_shield_generator', face: 0, w: 150 }, radar: { k: 'ut_radar', face: 1, w: 150 }, core: { k: 'ut_energy_core', face: 0, w: 140 },
  tank: { k: 'unit_tank', face: -1, w: 112 }, apc: { k: 'unit_apc', face: -1, w: 106 }, mech: { k: 'unit_mech', face: -1, w: 112 },
  artillery: { k: 'unit_artillery', face: 1, w: 112 }, rocket: { k: 'unit_rocket_launcher', face: -1, w: 108 }, drone: { k: 'unit_drone', face: 1, w: 84 }, bus: { k: 'unit_apc', face: -1, w: 132 },
};
const ART_FS = 192;
function artFrame(k, an, t) {
  const a = ART[k] && ART[k].anims[an];
  if (!a) return 0;
  const f = Math.floor(t * a.fps);
  return a.loop ? f % a.n : Math.min(a.n - 1, f);
}
// draws a 256-canvas asset so that its origin lands on (x, y); w = drawn width of the whole canvas in world units
function drawArt(k, x, y, w, o = {}) {
  const a = ART[k]; if (!a) return;
  let img = a.img, sx = 0;
  if (o.anim && a.anims[o.anim]) { img = a.anims[o.anim].img; sx = Math.min(a.anims[o.anim].n - 1, o.frame || 0) * ART_FS; }
  if (!img) return;
  const s = w / 256;
  ctx.save(); ctx.translate(x, y);
  if (o.flip) ctx.scale(-1, 1);
  if (o.flipY) ctx.scale(1, -1);
  if (o.alpha != null) ctx.globalAlpha *= o.alpha;
  ctx.drawImage(img, sx, 0, ART_FS, ART_FS, -a.origin[0] * s, -a.origin[1] * s, w, w);
  ctx.restore();
}
function muzzleAt(k, x, y, w, flip) {
  const a = ART[k];
  if (!a || !a.muzzle) return { x, y: y - w * 0.35 };
  const s = w / 256;
  return { x: x + (a.muzzle[0] - a.origin[0]) * s * (flip ? -1 : 1), y: y + (a.muzzle[1] - a.origin[1]) * s };
}
const lookOf = s => (s.type === 'gun' && s.lvl >= 2) ? LOOK.gatling : LOOK[s.type];
const lookFlip = (look, dx) => look.face !== 0 && dx !== 0 && Math.sign(dx) !== look.face;
const structFoot = s => s.y + CELL / 2 - 6;
const unitFoot = u => u.y + (DEF[u.type].fly ? 10 : u.type === 'engineer' ? 12 : 20);

function drawStructUnder(s) {
  // ground overlays that sit under everything: shield field, radar sweep, selection
  const d = DEF[s.type];
  if (s.type === 'shield') {
    const R = d.radius * lv(s).range;
    circle(s.x, s.y, R, 'rgba(63,208,255,' + (0.05 + (s.glow || 0) * 0.3) + ')');
    ctx.setLineDash([10, 8]); circle(s.x, s.y, R, null, 'rgba(63,208,255,0.35)', 2); ctx.setLineDash([]);
  } else if (s.type === 'core') {
    const R = d.radius * lv(s).range;
    ctx.setLineDash([4, 10]); circle(s.x, s.y, R, 'rgba(255,204,51,0.04)', 'rgba(255,204,51,0.35)', 2); ctx.setLineDash([]);
  } else if (s.type === 'radar') {
    const R = d.radius * lv(s).range;
    ctx.setLineDash([6, 10]); circle(s.x, s.y, R, null, 'rgba(76,217,100,0.25)', 2); ctx.setLineDash([]);
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(g.time * 2);
    const sw = ctx.createLinearGradient(0, 0, R, 0); sw.addColorStop(0, 'rgba(76,217,100,0.25)'); sw.addColorStop(1, 'rgba(76,217,100,0)');
    ctx.fillStyle = sw; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, -0.35, 0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(s.x + 4, structFoot(s) - 8, 36, 16, 0, 0, 6.283); ctx.fill();
}
// ---- Gun Tower drawn in code (crisp at any zoom, turret turns all the way round) ----
const GUN_HEAD = 66;   // turret height above the foot
const gunBarrelLen = s => s.lvl >= 2 ? 40 : 36;
function gunMuzzle(s) {
  const a = s.ang, L = gunBarrelLen(s) + 6;
  return { x: s.x + Math.cos(a) * L, y: structFoot(s) - GUN_HEAD + Math.sin(a) * L * 0.82 };
}
function octagon(cx, cy, rx, ry) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; ctx.lineTo(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); }
  ctx.closePath();
}
function drawGunTower(s) {
  const x = s.x, fy = structFoot(s), lvl = s.lvl, a = s.ang, ca = Math.cos(a), sa = Math.sin(a) * 0.82;
  const pulse = 0.6 + 0.4 * Math.sin(g.time * 4 + x);
  const shake = s.hitT > 0 ? Math.sin(g.time * 50) * 1.5 : 0;
  ctx.save(); ctx.translate(x + shake, fy); ctx.lineJoin = 'round';
  // ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(4, -4, 40, 15, 0, 0, 6.283); ctx.fill();
  // plinth: front band, then the octagonal top
  octagon(0, -8, 38, 17); ctx.fillStyle = '#1c2230'; ctx.fill();
  ctx.fillStyle = '#2a3142'; ctx.fillRect(-36, -22, 72, 14);
  octagon(0, -22, 38, 17); const top = ctx.createLinearGradient(0, -39, 0, -5); top.addColorStop(0, '#6b7790'); top.addColorStop(1, '#3a4356'); ctx.fillStyle = top; ctx.fill();
  ctx.strokeStyle = '#d9a93a'; ctx.lineWidth = 2; ctx.stroke();
  for (const bx of [-24, 0, 24]) { ctx.fillStyle = 'rgba(63,208,255,' + pulse + ')'; ctx.fillRect(bx - 4, -18, 8, 6); }
  ctx.fillStyle = '#e0b040'; ctx.fillRect(-30, -10, 6, 3); ctx.fillRect(24, -10, 6, 3);
  // column
  const col = ctx.createLinearGradient(-14, 0, 14, 0); col.addColorStop(0, '#2b3242'); col.addColorStop(0.5, '#556179'); col.addColorStop(1, '#232a38');
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-17, -28); ctx.lineTo(-12, -GUN_HEAD + 6); ctx.lineTo(12, -GUN_HEAD + 6); ctx.lineTo(17, -28); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#141820'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.5 * pulse) + ')'; ctx.fillRect(-2, -GUN_HEAD + 12, 4, 26);
  ctx.fillStyle = '#e0b040'; ctx.fillRect(-14, -34, 28, 3);
  // turret: barrels behind the head when aiming away from the camera
  const hy = -GUN_HEAD, rec = (s.recoil || 0) * 4 + (s.fireT > 0.2 ? 3 : 0);
  const drawBarrels = () => {
    const L = gunBarrelLen(s), ex = ca * (L - rec), ey = sa * (L - rec);
    ctx.save(); ctx.translate(0, hy); ctx.lineCap = 'round';
    const nx = -sa, ny = ca * 0.82; // across-the-barrel direction (squashed)
    if (lvl === 1) {
      for (const o of [-5, 5]) {
        ctx.strokeStyle = '#1a1f2a'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(nx * o, ny * o); ctx.lineTo(ex + nx * o, ey + ny * o); ctx.stroke();
        ctx.strokeStyle = '#4f5b72'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(nx * o, ny * o); ctx.lineTo(ex + nx * o, ey + ny * o); ctx.stroke();
        ctx.fillStyle = '#3fd0ff'; ctx.beginPath(); ctx.arc(ex + nx * o, ey + ny * o, 3.2, 0, 6.283); ctx.fill();
      }
    } else {
      // six barrels spinning: draw a sleeve, then barrel lines offset by the spin angle
      ctx.strokeStyle = '#141820'; ctx.lineWidth = 17; ctx.beginPath(); ctx.moveTo(ca * 6, sa * 6); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = '#2f3748'; ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(ca * 6, sa * 6); ctx.lineTo(ex, ey); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const ph = (s.spinA || 0) + i * Math.PI / 3, o = Math.sin(ph) * 5.5, front = Math.cos(ph) > 0;
        ctx.strokeStyle = front ? '#8fa0bd' : '#4a556b'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(ca * 10 + nx * o, sa * 10 + ny * o); ctx.lineTo(ex + nx * o, ey + ny * o); ctx.stroke();
      }
      for (const t of [0.35, 0.8]) { ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ca * L * t + nx * 8, sa * L * t + ny * 8); ctx.lineTo(ca * L * t - nx * 8, sa * L * t - ny * 8); ctx.stroke(); }
      ctx.fillStyle = '#0d1016'; ctx.beginPath(); ctx.ellipse(ex, ey, 6, 6 * (0.6 + 0.4 * Math.abs(ca)), a, 0, 6.283); ctx.fill();
      ctx.strokeStyle = '#3fd0ff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (lvl >= 3) for (const o of [-15, 15]) {
      const px = nx * o, py = ny * o - 4;
      ctx.fillStyle = '#2f3748'; ctx.fillRect(px - 6, py - 6, 12, 12); ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 1.5; ctx.strokeRect(px - 6, py - 6, 12, 12);
      ctx.fillStyle = '#ff4d3a'; for (const d of [-3, 3]) { ctx.beginPath(); ctx.arc(px + ca * 7 + d * 0.6, py + sa * 7 + d * 0.4, 2.4, 0, 6.283); ctx.fill(); }
    }
    ctx.restore();
  };
  if (sa < 0) drawBarrels();
  // head
  const head = ctx.createRadialGradient(-6, hy - 8, 2, 0, hy, 22);
  head.addColorStop(0, '#8b97ad'); head.addColorStop(1, '#2a3142');
  ctx.fillStyle = head; ctx.beginPath(); ctx.ellipse(0, hy, 20, 15, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#141820'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, hy + 2, 20, 15, 0, 0.2, Math.PI - 0.2); ctx.stroke();
  ctx.fillStyle = 'rgba(63,208,255,' + (0.6 + 0.4 * pulse) + ')'; ctx.beginPath(); ctx.ellipse(ca * 9, hy + sa * 9 - 3, 5, 3.5, 0, 0, 6.283); ctx.fill();
  // armour plates on both sides of the head turn with the aim
  for (const side of [-1, 1]) {
    const px = -sa * 17 * side, py = ca * 0.82 * 17 * side * 0.6 + hy;
    ctx.fillStyle = '#3a4356'; ctx.beginPath(); ctx.ellipse(px, py, 8, 10, a, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.5 * pulse) + ')'; ctx.beginPath(); ctx.arc(px, py, 2.4, 0, 6.283); ctx.fill();
  }
  if (sa >= 0) drawBarrels();
  ctx.restore();
  if (s.fireT > 0.22 && s.mz) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(s.mz.x, s.mz.y, 9 + Math.random() * 5, 'rgba(255,220,120,0.85)'); circle(s.mz.x, s.mz.y, 16, 'rgba(255,170,60,0.35)'); ctx.restore(); }
  ctx.fillStyle = '#3fd0ff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('★'.repeat(s.lvl), x, fy + 12);
  if (s.hp < s.max) hpBar(x, fy - 100, 44, s.hp / s.max);
}
function drawStruct(s) {
  if (s.type === 'gun') return drawGunTower(s);
  if (s.type === 'cleanser') return drawCleanser(s);
  const look = lookOf(s), x = s.x, fy = structFoot(s);
  let anim = null, frame = 0;
  if (s.fireT > 0 && ART[look.k].anims.fire) { anim = 'fire'; frame = Math.floor((0.33 - s.fireT) / 0.33 * ART[look.k].anims.fire.n); }
  else if (s.beam) { anim = 'fire'; frame = 1 + (Math.floor(g.time * 20) % 2); }
  else if (ART[look.k].anims.idle) { anim = 'idle'; frame = artFrame(look.k, 'idle', g.time); }
  const shake = s.hitT > 0 ? Math.sin(g.time * 50) * 1.5 : 0;
  drawArt(look.k, x + shake, fy, look.w * (1 + 0.04 * (s.lvl - 1)), { flip: s.flip, anim, frame });
  if (s.lvl > 1) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(x, fy - 10, 30 + s.lvl * 4, null, 'rgba(63,208,255,' + (0.12 * s.lvl) + ')', 2); ctx.restore(); }
  if (s.type === 'laser' && s.beam) {
    const t = s.beam, m = s.mz || { x, y: fy - 100 }, w = 3 + s.lvl + Math.sin(g.time * 40) * 1.5;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(63,208,255,0.45)'; ctx.lineWidth = w * 3; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(t.x, t.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(230,255,255,0.95)'; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(t.x, t.y); ctx.stroke();
    circle(t.x, t.y, 10 + Math.random() * 4, 'rgba(160,240,255,0.6)');
    ctx.restore();
  }
  ctx.fillStyle = '#3fd0ff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('★'.repeat(s.lvl), x, fy + 12);
  if (s.type === 'bunker') {
    const cap = bunkerCap(s), n = s.crew || 0, w = cap * 11;
    roundRect(x - w / 2 - 4, fy - look.w * 0.78 - 2, w + 8, 14, 7); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fill();
    for (let i = 0; i < cap; i++) circle(x - w / 2 + 5.5 + i * 11, fy - look.w * 0.78 + 5, 4, i < n ? '#4cd964' : 'rgba(255,255,255,0.18)');
  }
  if (s.hp < s.max) hpBar(x, fy - look.w * 0.85 - (s.type === 'bunker' ? 10 : 0), 44, s.hp / s.max);
}
function drawEngineer(u) {
  const bob = u.moving ? Math.sin(u.t * 14) * 1.5 : 0;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(u.x + 2, u.y + 10, 12, 4.5, 0, 0, 6.283); ctx.fill();
  drawCarryStack(u.x, u.y + 12, u.carry || 0, Math.cos(u.ang) < 0, 0);
  drawChar('engineer', u.x, u.y + 12, 40, u.moving ? Math.floor(u.t * 10) : 0, u.ang, u.hitT > 0);
  { const s2 = 40 / 64, hx = u.x + (Math.cos(u.ang) < 0 ? -1 : 1) * 12 * s2, hy = u.y + 12 - 46 * s2 + (u.working ? Math.sin(u.t * 18) * 3 : 0);   // wrench
    ctx.strokeStyle = '#9aa6b2'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + (Math.cos(u.ang) < 0 ? -9 : 9), hy - 8); ctx.stroke(); }
  if (u.working && u.job) {
    const o = u.job.o, ox = o.mx ?? o.x, oy = o.my ?? o.y;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(159,232,255,0.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(u.x + Math.cos(u.ang) * 14, u.y + Math.sin(u.ang) * 14);
    ctx.lineTo(ox + rand(-6, 6), oy + rand(-12, 4)); ctx.stroke(); ctx.restore();
  }
  if (u.job && u.job.kind === 'upgrade' && u.working) {
    const k = Math.min(1, (u.prog || 0) / ENG_BUILD_TIME);
    roundRect(u.x - 22, u.y - 34, 44, 7, 3); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill();
    ctx.fillStyle = '#3fd0ff'; ctx.fillRect(u.x - 21, u.y - 33, 42 * k, 5);
  }
  if (u.hp < u.max) hpBar(u.x, u.y - (u.working && u.job && u.job.kind === 'upgrade' ? 44 : 32), 30, u.hp / u.max);
  ctx.fillStyle = '#ffcc33'; ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★'.repeat(u.lvl), u.x, u.y + 24);
}
// Plough Bus: charges the nearest zombie near its post, rams it, backs off, repeats
function updateBus(u, dt) {
  const d = DEF.bus, m = lv(u);
  u.t += dt; u.cd -= dt; u.hitT = (u.hitT || 0) - dt;
  const t = pickTarget(u.hx, u.hy, d.range * m.range);
  let tx, ty, sp = d.speed;
  if (t && u.cd <= 0) { tx = t.x; ty = t.y; u.pt = null; }
  else if (t) { const a = Math.atan2(u.y - t.y, u.x - t.x); tx = u.x + Math.cos(a) * 60; ty = u.y + Math.sin(a) * 60; sp *= 0.5; }   // reverse for the next run
  else {
    if (!u.pt || Math.hypot(u.pt.x - u.x, u.pt.y - u.y) < 10) { const a = Math.random() * 6.283, r = rand(40, 120); u.pt = { x: u.hx + Math.cos(a) * r, y: u.hy + Math.sin(a) * r * 0.7 }; if (!inBase(u.pt.x, u.pt.y)) u.pt = { x: u.hx, y: u.hy }; }
    tx = u.pt.x; ty = u.pt.y; sp *= 0.35;
  }
  const dx = tx - u.x, dy = ty - u.y, dist = Math.hypot(dx, dy);
  if (dist > 4) {
    const st = Math.min(dist, sp * dt * (inPond(u.x, u.y) ? 0.6 : 1));
    u.x = clamp(u.x + dx / dist * st, 20, WW - 20); u.y = clamp(u.y + dy / dist * st, 20, WH - 20);
    u.moving = true; u.roll = (u.roll || 0) + st / 6;
    if (Math.abs(dx) > 2 && !(t && u.cd > 0)) u.flip = dx > 0;
    if (Math.random() < dt * 5) g.fx.push({ k: 'smoke', dust: true, x: u.x + (u.flip ? -1 : 1) * 40, y: u.y + 6, vx: 0, vy: -10, life: 0.6, s: 0.3 });
  } else u.moving = false;
  if (u.cd <= 0) {
    let hitAny = false;
    for (const z of g.zombies) {
      if (z.hp <= 0 || Math.hypot(z.x - u.x, z.y - u.y) > 46 + z.r) continue;
      const a = Math.atan2(z.y - u.y, z.x - u.x), kb = z.type === 'boss' ? 20 : z.type === 'brute' ? 45 : 90;
      moveZombie(z, Math.cos(a) * kb, Math.sin(a) * kb); z.stun = Math.max(z.stun || 0, 0.6);
      hurt(z, d.dmg * m.dmg, u); hitAny = true;
    }
    if (hitAny) { u.cd = 1 / d.rate; sfx('hit'); buzz(20); g.fx.push({ k: 'ring', x: u.x, y: u.y, t: 0, r: 50, c: '255,204,51' }); }
  }
}
function drawUnit(u) {
  if (u.type === 'engineer') return drawEngineer(u);
  if (u.type === 'bus') {
    const w = 132 * (1 + 0.04 * (u.lvl - 1)), fy = u.y + 26, bob = u.moving ? Math.abs(Math.sin(u.t * 14)) * 1.5 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(u.x + 3, fy - 8, w * 0.36, w * 0.1, 0, 0, 6.283); ctx.fill();
    drawGm('bus', u.x + (u.hitT > 0 ? Math.sin(g.time * 50) * 1.5 : 0), fy - bob, w, u.flip);
    if (u.hp < u.max) hpBar(u.x, fy - w * 0.72, 40, u.hp / u.max);
    ctx.fillStyle = '#3fd0ff'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★'.repeat(u.lvl), u.x, fy + 12);
    return;
  }
  const d = DEF[u.type], look = LOOK[u.type], fy = unitFoot(u);
  const w = look.w * (u.temp ? 0.75 : 1) * (1 + 0.04 * (u.lvl - 1));
  let anim = null, frame = 0;
  const A = ART[look.k].anims;
  if (u.fireT > 0 && A.fire) { anim = 'fire'; frame = Math.floor((0.33 - u.fireT) / 0.33 * A.fire.n); }
  else if (d.fly && A.hover) { anim = 'hover'; frame = artFrame(look.k, 'hover', u.t + u.seed); }
  else if (u.moving && (A.walk || A.move)) { anim = A.walk ? 'walk' : 'move'; frame = artFrame(look.k, anim, u.t); }
  if (d.fly) { ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(u.x + 14, u.y + 30, 20, 10, 0, 0, 6.283); ctx.fill(); }
  else { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(u.x + 3, fy - 6, w * 0.3, w * 0.11, 0, 0, 6.283); ctx.fill(); }
  const hit = u.hitT > 0 ? Math.sin(g.time * 50) * 1.5 : 0;
  drawArt(look.k, u.x + hit, fy, w, { flip: u.flip, anim, frame, alpha: u.temp && u.life < 2 ? Math.max(0.2, u.life / 2) : null });
  if (u.type === 'apc') drawWheels(u, fy, w, anim === 'move' ? -Math.abs(Math.sin(frame / 6 * Math.PI)) * w * 0.012 : 0);
  if (u.hp < u.max) hpBar(u.x, fy - w * 0.75, 40, u.hp / u.max);
  if (!u.temp) { ctx.fillStyle = '#3fd0ff'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('★'.repeat(u.lvl), u.x, fy + 12); }
}
// wheel hubs over the APC picture (wheel centres measured on the sprite, as fractions of its width from the origin)
const APC_WHEELS = [[0.021, -0.096, 1], [0.146, -0.143, 0.9], [0.25, -0.19, 0.8]];
function drawWheels(u, fy, w, dy) {
  const sgn = u.flip ? -1 : 1, rot = (u.roll || 0) * (u.flip ? -1 : 1);
  ctx.save(); ctx.lineCap = 'round';
  for (const [fx, fyy, k] of APC_WHEELS) {
    const cx = u.x + sgn * fx * w, cy = fy + fyy * w + dy, ry = w * 0.05 * k, rx = ry * 0.72;
    ctx.fillStyle = '#1b1e24'; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#7d8796'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) { const a = rot + i * 2.094; ctx.beginPath(); ctx.moveTo(cx - Math.cos(a) * rx * 0.8, cy - Math.sin(a) * ry * 0.8); ctx.lineTo(cx + Math.cos(a) * rx * 0.8, cy + Math.sin(a) * ry * 0.8); ctx.stroke(); }
    ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.3, ry * 0.3, 0, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}
function drawAirShadow(x, y, s) { ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(x + 40, y + 70, 34 * s, 14 * s, 0, 0, 6.283); ctx.fill(); }
function drawAir(a) {
  if (a.t < 0) return;
  switch (a.kind) {
    case 'fighter': drawAirShadow(a.x, a.y, 1); drawArt('air_fighter_jet', a.x, a.y, 160, { flip: a.vx > 0, anim: 'fly', frame: artFrame('air_fighter_jet', 'fly', a.t) }); break;
    case 'bomber': drawAirShadow(a.x, a.y, 1.5); drawArt('air_bomber', a.x, a.y, 210, { flip: a.vx > 0, anim: 'fly', frame: artFrame('air_bomber', 'fly', a.t) }); break;
    case 'strikejet': drawAirShadow(a.x, a.y, 0.8); drawArt('air_fighter_jet', a.x, a.y, 120, { flip: a.vx > 0, anim: 'fly', frame: artFrame('air_fighter_jet', 'fly', a.t) }); break;
    case 'gunship': {
      const vx = a.phase === 'circle' ? -Math.sin(a.a) : 1;
      drawAirShadow(a.x, a.y, 1.4);
      drawArt('air_gunship', a.x, a.y, 190, { flip: vx > 0, anim: 'fly', frame: artFrame('air_gunship', 'fly', a.t) });
      if (a.flashT > 0) drawFlash(a.x, a.y + 20, a.aim || 0, 40, 0.45);
      break;
    }
    case 'heli':
      drawAirShadow(a.x, a.y, 1);
      drawArt('air_helicopter', a.x, a.y, 160, { flip: Math.cos(a.ang) > 0, anim: 'fly', frame: artFrame('air_helicopter', 'fly', a.t) });
      if (a.flash > 0) drawFlash(a.x, a.y + 20, a.ang, 40, 0.3);
      break;
    case 'skymissile': {
      const k = Math.min(1, a.t / a.fall), y = a.y - (1 - k) * 600;
      circle(a.x, a.y, 30 * k + 10, null, 'rgba(255,60,60,0.6)', 2);
      drawArt('fx_missile_trail', a.x, y, 150, { flipY: true });
      break;
    }
    case 'orbital': {
      const k = Math.min(1, a.t / 1.2);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      if (!a.fired) {
        circle(a.x, a.y, 115 * (1.2 - k), null, 'rgba(120,200,255,0.8)', 3);
        ctx.strokeStyle = 'rgba(120,200,255,' + (0.3 + 0.3 * Math.random()) + ')'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(a.x, a.y - 900); ctx.lineTo(a.x, a.y); ctx.stroke();
      } else {
        const f = 1 - Math.min(1, (a.t - 1.2) / 0.9), w = 60 * f + 10;
        const gr = ctx.createLinearGradient(a.x - w, 0, a.x + w, 0);
        gr.addColorStop(0, 'rgba(63,208,255,0)'); gr.addColorStop(0.5, 'rgba(230,255,255,' + f + ')'); gr.addColorStop(1, 'rgba(63,208,255,0)');
        ctx.fillStyle = gr; ctx.fillRect(a.x - w, a.y - 1000, w * 2, 1000);
      }
      ctx.restore();
      if (a.fired) drawArt('sp_orbital_strike', a.x, a.y + 40, 300, { anim: 'play', frame: artFrame('sp_orbital_strike', 'play', a.t - 1.2) });
      break;
    }
    case 'emp': drawArt('sp_emp_blast', a.x, a.y + 60, 520, { anim: 'play', frame: artFrame('sp_emp_blast', 'play', a.t * 1.3) }); break;
    case 'nuke':
      if (!a.fired) {
        const p = 0.5 + 0.5 * Math.sin(a.t * 12);
        circle(a.x, a.y, 340, 'rgba(255,60,30,' + 0.08 * p + ')', 'rgba(255,60,30,0.8)', 4);
        ctx.fillStyle = '#ff4d4d'; ctx.font = '900 28px system-ui'; ctx.textAlign = 'center'; ctx.fillText('☢ ' + Math.ceil(2.5 - a.t), a.x, a.y + 10);
        drawArt('fx_missile_trail', a.x, a.y - (1 - Math.min(1, a.t / 2.5)) * 800, 240, { flipY: true });
      } else drawArt('sp_nuke', a.x, a.y + 160, 680, { anim: 'play', frame: artFrame('sp_nuke', 'play', (a.t - 2.5) * 0.9) });
      break;
    case 'repair':
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(a.x + 20, a.y + 40, 18, 9, 0, 0, 6.283); ctx.fill();
      if (a.phase === 'fix') {
        circle(a.x, a.y, 260, null, 'rgba(76,217,100,0.3)', 2);
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(76,217,100,0.7)'; ctx.lineWidth = 3;
        for (const [bx, by] of a.beams || []) { ctx.beginPath(); ctx.moveTo(a.x, a.y - 30); ctx.lineTo(bx, by); ctx.stroke(); }
        ctx.restore();
      }
      drawArt('sp_repair_drone', a.x, a.y + 20, 120, { anim: 'hover', frame: artFrame('sp_repair_drone', 'hover', a.t) });
      break;
    case 'supply': {
      const k = Math.min(1, a.t / a.fall), y = a.y - (1 - k) * 300;
      ctx.fillStyle = 'rgba(0,0,0,' + (0.15 + 0.2 * k) + ')'; ctx.beginPath(); ctx.ellipse(a.x + 6, a.y + 8, 18 * k + 6, 8 * k + 3, 0, 0, 6.283); ctx.fill();
      drawArt('sp_supply_drop', a.x, y + 20, 130);
      break;
    }
  }
}
function drawPickup(p) {
  if (p.t > 20 && Math.sin(p.t * 20) > 0) return;
  const k = { health: 'ut_health_pack', ammo: 'ut_ammo_crate', power: 'ut_power_up', money: 'ut_money_crate' }[p.type];
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 12, 16, 6, 0, 0, 6.283); ctx.fill();
  drawArt(k, p.x, p.y + 14, 70, { anim: 'idle', frame: artFrame(k, 'idle', p.t) });
}

// steel deck plate for a base tile: panel seams, rivets, painted guide lines
let hazardPat = null;
function drawDeck(x, y, cx, cy) {
  const shade = ((cx * 7 + cy * 13) % 5) * 3;
  ctx.fillStyle = 'rgb(' + (156 + shade) + ',' + (163 + shade) + ',' + (170 + shade) + ')'; ctx.fillRect(x, y, CELL, CELL);
  ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.fillRect(x + 2, y + 2, CELL / 2 - 3, CELL / 2 - 3); ctx.fillRect(x + CELL / 2 + 1, y + CELL / 2 + 1, CELL / 2 - 3, CELL / 2 - 3);
  ctx.strokeStyle = 'rgba(30,36,44,0.35)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.75, y + 0.75, CELL - 1.5, CELL - 1.5);
  ctx.strokeStyle = 'rgba(30,36,44,0.15)'; ctx.beginPath(); ctx.moveTo(x + CELL / 2, y); ctx.lineTo(x + CELL / 2, y + CELL); ctx.moveTo(x, y + CELL / 2); ctx.lineTo(x + CELL, y + CELL / 2); ctx.stroke();
  ctx.fillStyle = 'rgba(30,36,44,0.4)'; for (const [a, b] of [[5, 5], [CELL - 5, 5], [5, CELL - 5], [CELL - 5, CELL - 5]]) ctx.fillRect(x + a - 1, y + b - 1, 2, 2);
  if ((cx * 3 + cy) % 7 === 0) { ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + 12, y + 14); ctx.lineTo(x + 12, y + CELL - 14); ctx.lineTo(x + 30, y + CELL - 14); ctx.stroke(); }
  if ((cx + cy * 5) % 9 === 0) { ctx.strokeStyle = 'rgba(242,194,48,0.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 16, y + CELL - 18); ctx.lineTo(x + CELL / 2, y + 22); ctx.lineTo(x + CELL - 16, y + CELL - 18); ctx.stroke(); }
}
// space around the floating map: stars (screen space, slow parallax)
let starCanvas = null;
function drawSpace() {
  if (!starCanvas) {
    starCanvas = document.createElement('canvas'); starCanvas.width = 512; starCanvas.height = 512;
    const x = starCanvas.getContext('2d'); x.fillStyle = '#060912'; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 160; i++) { x.fillStyle = 'rgba(255,255,255,' + (0.3 + Math.random() * 0.7) + ')'; const r = Math.random() < 0.1 ? 1.6 : 0.8; x.beginPath(); x.arc(Math.random() * 512, Math.random() * 512, r, 0, 6.283); x.fill(); }
  }
  const ox = -((g.cam.x * 0.15) % 512) - 512, oy = -((g.cam.y * 0.15) % 512) - 512;
  for (let x = ox; x < W; x += 512) for (let y = oy; y < H; y += 512) ctx.drawImage(starCanvas, x, y);
}
// ringed planet, platform rim and landing pads with parked ships, outside the map edges (world space)
function drawSpaceport() {
  const px = -330, py = WH * 0.3, R = 240;
  ctx.save();
  ctx.strokeStyle = 'rgba(210,190,150,0.35)'; ctx.lineWidth = 18; ctx.beginPath(); ctx.ellipse(px, py, R * 1.9, R * 0.45, -0.35, Math.PI * 0.95, Math.PI * 2.05); ctx.stroke();
  const pg = ctx.createRadialGradient(px + 70, py - 80, 20, px, py, R); pg.addColorStop(0, '#f0dcb4'); pg.addColorStop(0.6, '#c9a878'); pg.addColorStop(1, '#5a4630');
  ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, py, R, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 0.25; ctx.strokeStyle = '#8a6a44'; ctx.lineWidth = 10; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.ellipse(px, py + i * 60, R * Math.sqrt(1 - (i * 60 / R) ** 2), 8, 0, 0, 6.283); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(230,210,170,0.55)'; ctx.lineWidth = 14; ctx.beginPath(); ctx.ellipse(px, py, R * 1.9, R * 0.45, -0.35, -Math.PI * 0.05, Math.PI * 0.95); ctx.stroke();
  ctx.restore();
  // landing pads bolted to the platform, with parked ships
  for (const [x, y, k, w] of [[WW + 130, WH * 0.35, 'air_gunship', 170], [WW + 130, WH * 0.72, 'air_fighter_jet', 150], [-130, WH * 0.78, 'air_bomber', 190]]) {
    ctx.fillStyle = '#5a626c'; ctx.fillRect(x - 110, y - 90, 220, 180); ctx.fillStyle = '#6c757f'; ctx.fillRect(x - 104, y - 84, 208, 168);
    ctx.fillStyle = hazardPat || '#f2c230'; ctx.fillRect(x - 110, y - 90, 220, 6); ctx.fillRect(x - 110, y + 84, 220, 6);
    ctx.strokeStyle = 'rgba(242,194,48,0.8)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, 62, 0, 6.283); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 10, y + 30, w * 0.32, w * 0.12, 0, 0, 6.283); ctx.fill();
    if (ART[k]) drawArt(k, x, y, w, { flip: x < 0, anim: 'fly', frame: 0 });
  }
  // platform rim around the map
  ctx.fillStyle = '#3a4048'; ctx.fillRect(-16, -16, WW + 32, 16); ctx.fillRect(-16, WH, WW + 32, 16); ctx.fillRect(-16, 0, 16, WH); ctx.fillRect(WW, 0, 16, WH);
  ctx.fillStyle = hazardPat || '#f2c230'; ctx.fillRect(-16, WH + 10, WW + 32, 6); ctx.fillRect(-16, -16, WW + 32, 6);
  ctx.fillStyle = '#4a515a'; ctx.fillRect(WW + 16, WH * 0.35 - 30, 14, 60); ctx.fillRect(WW + 16, WH * 0.72 - 30, 14, 60); ctx.fillRect(-30, WH * 0.78 - 30, 14, 60);
}
function draw() {
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  if (!bgCanvas) buildBackground();
  ctx.fillStyle = '#20140c'; ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.beginPath(); ctx.rect(0, HUD_H, W, viewH()); ctx.clip();
  ctx.translate(W / 2, HUD_H + viewH() / 2);
  if (g.shake > 0) ctx.translate(rand(-g.shake, g.shake) * 0.5, rand(-g.shake, g.shake) * 0.5);
  ctx.scale(ZOOM, ZOOM);
  ctx.translate(-g.cam.x, -g.cam.y);
  ctx.save(); ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0); ctx.beginPath(); ctx.rect(0, HUD_H, W, viewH()); ctx.clip(); drawSpace(); ctx.restore();
  drawSpaceport();
  const vx0 = g.cam.x - W / ZOOM / 2 - CELL, vx1 = g.cam.x + W / ZOOM / 2 + CELL;
  const vy0 = g.cam.y - viewH() / ZOOM / 2 - CELL, vy1 = g.cam.y + viewH() / ZOOM / 2 + CELL;
  const vis = (x, y, m = 0) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;

  ctx.drawImage(bgCanvas, 0, 0);

  for (const k of g.owned) {
    const [cx, cy] = k.split(',').map(Number);
    const x = cx * CELL, y = cy * CELL;
    if (!vis(x + 40, y + 40)) continue;
    drawDeck(x, y, cx, cy);
  }
  // yellow-and-black hazard stripes along the outer edge of the deck
  if (!hazardPat) { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.fillStyle = '#1c1e22'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#f2c230'; x.beginPath(); x.moveTo(0, 0); x.lineTo(8, 0); x.lineTo(0, 8); x.moveTo(16, 0); x.lineTo(16, 8); x.lineTo(8, 16); x.lineTo(0, 16); x.fill(); hazardPat = ctx.createPattern(c, 'repeat'); }
  ctx.fillStyle = hazardPat;
  for (const k of g.owned) {
    const [cx, cy] = k.split(',').map(Number), x = cx * CELL, y = cy * CELL;
    if (!vis(x + 40, y + 40)) continue;
    if (!g.owned.has(ck(cx, cy - 1))) ctx.fillRect(x, y, CELL, 7);
    if (!g.owned.has(ck(cx, cy + 1))) ctx.fillRect(x, y + CELL - 7, CELL, 7);
    if (!g.owned.has(ck(cx - 1, cy))) ctx.fillRect(x, y, 7, CELL);
    if (!g.owned.has(ck(cx + 1, cy))) ctx.fillRect(x + CELL - 7, y, 7, CELL);
  }

  drawBlight();
  for (const d of g.decals) {
    if (!vis(d.x, d.y)) continue;
    ctx.globalAlpha = Math.min(1, d.life / 3) * 0.88;
    if (d.img === 'crater') drawArt('tr_crater', d.x, d.y, 150 * d.s);
    else if (d.img === 'rubble') drawArt('tr_rubble', d.x, d.y + 24, 130 * d.s);
    else drawRot(SPR[d.img], d.x, d.y, d.a, d.s);
  }
  ctx.globalAlpha = 1;
  for (const st of g.steps) { if (!vis(st.x, st.y)) continue; ctx.save(); ctx.globalAlpha = Math.min(0.5, st.life / 3); ctx.translate(st.x, st.y); ctx.rotate(st.a + Math.PI * 0.75); if (gmOk('steps')) ctx.drawImage(GM.steps, -10, -9, 20, 18); ctx.restore(); }
  for (const c of g.corpses) {
    if (!vis(c.x, c.y)) continue;
    const a = c.t < 1.4 ? 1 : 1 - (c.t - 1.4) / 0.8, w = 64 * c.sc * (c.boss ? 1.1 : 1);
    if (c.boss) { ctx.save(); ctx.filter = 'hue-rotate(200deg) brightness(0.8)'; }
    drawGm('crawler', c.x, c.y + 14, w, c.flip, Math.max(0, a));
    if (c.boss) ctx.restore();
  }
  for (const sc of g.scrap) {
    if (!vis(sc.x, sc.y)) continue;
    const k = Math.min(1, sc.t * 2.5), b = k < 1 ? 0 : Math.sin(g.time * 4 + sc.x) * 2, fade = sc.t > 55 ? (60 - sc.t) / 5 : 1;
    const px = sc.sx === undefined ? sc.x : sc.sx + (sc.x - sc.sx) * k, py = sc.sy === undefined ? sc.y : sc.sy + (sc.y - sc.sy) * k;
    ctx.globalAlpha = fade; drawScrapPiece(px, py - 4 - b - Math.sin(k * Math.PI) * 34, sc.kind, 1.5); ctx.globalAlpha = 1;
  }
  for (const r of g.rescues) {
    if (!vis(r.x, r.y)) continue;
    const pulse = 0.5 + 0.5 * Math.sin(g.time * 4 + r.seed);
    ctx.save(); ctx.translate(r.x, r.y + 6); ctx.scale(1, 0.55); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(90,255,140,' + (0.25 + 0.2 * pulse) + ')'; ctx.fillRect(-34, -34, 68, 68);
    ctx.strokeStyle = 'rgba(160,255,190,0.95)'; ctx.lineWidth = 4; ctx.strokeRect(-34, -34, 68, 68);
    if (r.t > 0) { ctx.fillStyle = 'rgba(255,255,255,0.45)'; const k = Math.min(1, r.t); ctx.fillRect(-34, 34 - 68 * k, 68, 68 * k); }
    ctx.restore();
    for (let i = 0; i < r.n; i++) drawChar('soldier' + (2 + i), r.x - 12 + i * 24, r.y + 10, 40, 0, Math.PI / 2 + (i ? -0.6 : 0.6), false);
    ctx.font = '22px system-ui'; ctx.textAlign = 'center'; ctx.fillText('🆘', r.x, r.y - 46 - 4 * pulse);
  }
  for (const c of g.crates) { if (!vis(c.x, c.y)) continue; const k = Math.min(1, c.t * 2.5), px = c.sx + (c.x - c.sx) * k, py = c.sy + (c.y - c.sy) * k; drawCrate(px, py - Math.sin(k * Math.PI) * 40 - 3 * Math.sin(g.time * 4), c.type, 1.1); }
  for (const f of g.flyCoins) { const k = Math.min(1, f.t); drawScrapPiece(f.x0 + (f.x1 - f.x0) * k, f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * 60, 3, 1.1); }

  for (const f of g.fires) {
    if (!vis(f.x, f.y)) continue;
    ctx.globalAlpha = Math.min(1, f.t);
    drawArt('fx_fire', f.x, f.y + f.r * 0.45, f.r * 3, { anim: 'burn', frame: artFrame('fx_fire', 'burn', g.time + f.x * 0.01) });
    ctx.globalAlpha = 1;
  }

  for (const cx of SOCKETS) {   // tower sockets behind the long wall
    const x = cx * CELL, y = WR * CELL, has = g.structs.has(ck(cx, WR));
    if (!vis(x + 40, y + 40)) continue;
    ctx.fillStyle = '#3a4350'; ctx.fillRect(x + 4, y + 2, CELL - 8, CELL - 10);
    ctx.fillStyle = '#566170'; ctx.fillRect(x + 8, y + 6, CELL - 16, CELL - 18);
    ctx.fillStyle = hazardPat || '#e0b030'; ctx.fillRect(x + 4, y + CELL - 14, CELL - 8, 6);
    if (!has) {
      const pulse = 0.5 + 0.5 * Math.sin(g.time * 4);
      ctx.setLineDash([7, 5]); ctx.strokeStyle = 'rgba(63,208,255,' + (0.5 + 0.4 * pulse) + ')'; ctx.lineWidth = 2; ctx.strokeRect(x + 10, y + 8, CELL - 20, CELL - 22); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(200,240,255,0.9)'; ctx.font = 'bold 22px system-ui'; ctx.textAlign = 'center'; ctx.fillText('+', x + 40, y + 38);
    }
    const pad = padAt(cx, WR), paid = g.padPaid.get(ck(cx, WR)) || 0;
    if (pad) {
      if (paid > 0) { ctx.fillStyle = 'rgba(255,204,51,0.4)'; const ph = (CELL - 22) * paid / pad.cost; ctx.fillRect(x + 10, y + CELL - 14 - ph, CELL - 20, ph); }
      ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffcc33';
      ctx.fillText((pad.kind === 'up' ? '⬆ ' : '') + Math.ceil(pad.cost - paid), x + 46, y + CELL - 20); coinIcon(x + 22, y + CELL - 25, 5);
    }
  }
  const ec = expandCost();
  for (const [k] of g.loot) {
    const [cx, cy] = k.split(',').map(Number);
    const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
    if (!vis(x, y)) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 22, 26, 9, 0, 0, 6.283); ctx.fill();
    drawArt('ut_money_crate', x, y + 26, 96);
  }
  {
    const fighting = g.phase === 'wave', pulse = 0.5 + 0.5 * Math.sin(g.time * 4), seen = new Set();
    for (const k of g.owned) {
      const [cx, cy] = k.split(',').map(Number);
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy, nk = ck(nx, ny);
        if (seen.has(nk) || !isFrontier(nx, ny) || (g.livePads && !g.livePads.has(nk))) continue;
        seen.add(nk);
        const x = nx * CELL, y = ny * CELL;
        if (!vis(x + 40, y + 40)) continue;
        const paid = g.padPaid.get(nk) || 0, afford = g.coins + g.carry * SCRAP_VALUE() + paid >= ec;
        if (fighting) ctx.globalAlpha = afford ? 0.6 : 0.3;
        ctx.fillStyle = afford ? 'rgba(63,208,255,' + (0.10 + 0.10 * pulse) + ')' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(x + 4, y + 4, CELL - 8, CELL - 8);
        ctx.setLineDash([8, 6]); ctx.strokeStyle = afford ? 'rgba(63,208,255,0.8)' : 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
        ctx.strokeRect(x + 6, y + 6, CELL - 12, CELL - 12); ctx.setLineDash([]);
        ctx.textAlign = 'center'; ctx.fillStyle = afford ? '#fff' : 'rgba(255,255,255,0.5)';
        ctx.font = 'bold 26px system-ui'; ctx.fillText('+', x + 40, y + 40);
        if (paid > 0) { ctx.fillStyle = 'rgba(255,204,51,0.35)'; const ph = (CELL - 12) * paid / ec; ctx.fillRect(x + 6, y + CELL - 6 - ph, CELL - 12, ph); }
        if (g.padKey === nk && g.padT > 0) { ctx.strokeStyle = '#ffcc33'; ctx.lineWidth = 3; ctx.strokeRect(x + 4, y + 4, CELL - 8, CELL - 8); }
        ctx.font = 'bold 14px system-ui'; ctx.fillStyle = afford ? '#ffcc33' : '#ff8a8a'; ctx.fillText(Math.ceil(ec - paid), x + 46, y + 62);
        coinIcon(x + 28, y + 57, 6);
        ctx.globalAlpha = 1;
      }
    }
  }

  {

  }

  for (const s of g.structs.values()) if (vis(s.x, s.y, s.type === 'shield' || s.type === 'radar' ? 280 : 0)) drawStructUnder(s);
  if (g.sel && g.sel.hp > 0) {
    const s = g.sel, d = DEF[s.type];
    const r = (d.range || d.radius || 0) * lv(s).range * (d.cat === 'tower' ? radarBonus(s.x, s.y) : 1);
    if (r) { ctx.setLineDash([8, 8]); circle(s.x, s.y, r, 'rgba(63,208,255,0.06)', 'rgba(63,208,255,0.7)', 2); ctx.setLineDash([]); }
  }
  for (const f of g.fences.values()) if (vis(f.mx, f.my) && (f.tier === 1 || f.hp <= 0)) drawFence(f);
  if (g.selFence) { const f = g.selFence; ctx.strokeStyle = 'rgba(63,208,255,0.9)'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2, f.y2); ctx.stroke(); }
  for (const p of g.pickups) if (vis(p.x, p.y)) drawPickup(p);

  const hs = g.hero;
  const drawZombie = z => {
    const zw = 38 * z.sc, fy = z.y + z.r * 0.55, busy = z.atk || z.atkS;
    const fr = Math.floor(g.time * (z.type === 'runner' ? 9 : busy ? 8 : 5) + z.wob);
    drawChar(z.type, z.x, fy, zw, z.stun > 0 ? 0 : fr, z.ang, z.hitT > 0);
    if (z.stun > 0) circle(z.x, z.y, z.r + 4, null, 'rgba(127,232,255,0.8)', 2);
    if (z.type === 'boss') {
      const w = 110, y = fy - zw * 1.85;
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(z.x - w / 2 - 2, y - 2, w + 4, 11);
      ctx.fillStyle = '#ff2a2a'; ctx.fillRect(z.x - w / 2, y, w * Math.max(0, z.hp / z.max), 7);
      ctx.font = '20px system-ui'; ctx.textAlign = 'center'; ctx.fillText('💀', z.x - w / 2 - 14, y + 9);
    } else if (z.hp < z.max) {
      const w = (z.small ? 34 : 26) * z.sc, y = fy - zw * (z.small ? 1.5 : 1.35);
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(z.x - w / 2, y, w, 3);
      ctx.fillStyle = '#ff4d4d'; ctx.fillRect(z.x - w / 2, y, w * Math.max(0, z.hp / z.max), 3);
    }
    };
  const drawSoldier = s => {
    if (s.inside) return;
    const sw = 40, fy = s.y + 10, moving = Math.hypot(s.x - (s.px ?? s.x), s.y - (s.py ?? s.y)) > 0.2; s.px = s.x; s.py = s.y;
    const m = drawChar(s.spr, s.x, fy, sw, moving ? Math.floor(g.time * 8 + s.idx) : 0, s.ang, (s.hitT || 0) > 0);
    if (m) { s.mz = m; if (s.flash > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(m.x, m.y, 6 + Math.random() * 3, 'rgba(255,220,120,0.9)'); ctx.restore(); } }
    if (s.hp < s.max) hpBar(s.x, fy - 58, 30, s.hp / s.max);
    };
  const drawHero = () => {
  if (hs.dead) {
    circle((HQX + 0.5) * CELL, (HQY + 1.5) * CELL, 26, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(Math.ceil(hs.respawnT), (HQX + 0.5) * CELL, (HQY + 1.5) * CELL + 7);
  } else {
    const buffed = g.buff.ammo > 0 || g.buff.power > 0;
    ctx.strokeStyle = hs.hurtT > -0.15 ? 'rgba(255,60,60,0.95)' : buffed ? 'rgba(255,204,51,0.95)' : 'rgba(76,217,100,0.9)'; ctx.lineWidth = 3;
    ctx.save(); ctx.translate(hs.x, hs.y + 8); ctx.scale(1, 0.55);
    ctx.fillStyle = 'rgba(255,214,50,0.35)'; ctx.beginPath(); ctx.arc(0, 0, 26, 0, 6.283); ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = hs.hurtT > -0.15 ? 'rgba(255,60,60,0.95)' : 'rgba(255,214,50,0.95)'; ctx.stroke();
    ctx.setLineDash([14, 12]); ctx.lineDashOffset = -g.time * 12; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.arc(0, -14, heroStats().range, 0, 6.283); ctx.stroke(); ctx.restore();
    if (buffed) { ctx.beginPath(); ctx.arc(hs.x, hs.y, 24, g.time * 3, g.time * 3 + 4.4); ctx.stroke(); }
    if (g.heroGlow > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; const gr = ctx.createRadialGradient(hs.x, hs.y - 24, 4, hs.x, hs.y - 24, 46); gr.addColorStop(0, 'rgba(255,220,90,' + 0.8 * g.heroGlow + ')'); gr.addColorStop(1, 'rgba(255,200,40,0)'); ctx.fillStyle = gr; ctx.fillRect(hs.x - 50, hs.y - 74, 100, 100); ctx.restore(); }
    const hw = 46, fy = hs.y + 12, moving = Math.abs(hs.vx || 0) + Math.abs(hs.vy || 0) > 8;
    drawCarryStack(hs.x, fy, g.carry, Math.cos(hs.ang) < 0, heroCap());
    const m = drawChar('hero', hs.x, fy, hw, moving ? Math.floor(g.time * 9) : 0, hs.ang, hs.hurtT > -0.12);
    if (m) { hs.mz = m; if (hs.flash > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(m.x, m.y, 8 + Math.random() * 4, 'rgba(255,220,120,0.9)'); ctx.restore(); } }
    hpBar(hs.x, fy - 66, 44, hs.hp / hs.max);
  }
  };
  if (hs.tgt && hs.tgt.hp > 0 && !hs.dead && gmOk('target')) {
    const t = hs.tgt, r = 22 * (t.sc || 1.5);
    ctx.save(); ctx.globalAlpha = 0.75; ctx.translate(t.x, t.y + (t.r || 20) * 0.45); ctx.scale(1, 0.55); ctx.rotate(g.time * 1.5);
    ctx.drawImage(GM.target, -r, -r * 0.81, r * 2, r * 1.62); ctx.restore();
  }
  if (g.carry > 0) {   // drop-off zone around the HQ
    const pr = 0.5 + 0.5 * Math.sin(g.time * 4);
    ctx.save(); ctx.setLineDash([12, 10]); ctx.lineDashOffset = -g.time * 30;
    circle((HQX + 0.5) * CELL, (HQY + 0.5) * CELL, 120, 'rgba(255,204,51,' + (0.06 + 0.06 * pr) + ')', 'rgba(255,204,51,' + (0.5 + 0.4 * pr) + ')', 3);
    ctx.restore();
  }
  const items = [];
  items.push([(HQY + 1) * CELL - 6, drawHQ]);
  if (g.squadMode !== 'follow' && g.soldiers.length && g.stage !== 'land') {
    const posts = guardPosts();
    for (const sd of g.soldiers) { const pp = posts[sd.idx]; if (!pp || sd.bunker || !vis(pp[0], pp[1])) continue; if (Math.hypot(sd.x - pp[0], sd.y - pp[1]) < 30) continue; items.push([pp[1] + 8, () => drawGm('flag_blue', pp[0] + 10, pp[1] + 12, 26, false, 0.85)]); }
  }
  for (const s of g.structs.values()) if (vis(s.x, s.y)) items.push([structFoot(s), s.popT > 0 ? () => { const f = structFoot(s), k = 1 + Math.sin(s.popT / 0.4 * Math.PI) * 0.25; ctx.save(); ctx.translate(s.x, f); ctx.scale(k, 2 - k); ctx.translate(-s.x, -f); drawStruct(s); ctx.restore(); } : () => drawStruct(s)]);
  for (const n of g.nests || []) if (vis(n.x, n.y, 60)) items.push([n.y + 20, () => drawNest(n)]);
  for (const f of g.fences.values()) if (f.tier > 1 && f.hp > 0 && vis(f.mx, f.my)) items.push([(f.horiz ? f.y1 : f.y2) + 6, () => drawSteelWall(f)]);
  for (const f of g.lwall || []) if (vis(f.mx, f.my)) items.push([f.y1 + 4, () => drawLongWall(f)]);
  for (const z of g.zombies) if (vis(z.x, z.y)) items.push([z.y + z.r * 0.4, () => drawZombie(z)]);
  for (const u of g.units) if (!DEF[u.type].fly && vis(u.x, u.y)) items.push([unitFoot(u), () => drawUnit(u)]);
  for (const s of g.soldiers) items.push([s.y + 10, () => drawSoldier(s)]);
  items.push([hs.y + 12, drawHero]);
  items.sort((p, q) => p[0] - q[0]);
  for (const [, fn] of items) fn();

  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const b of g.bullets) {
    ctx.strokeStyle = b.color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  for (const t of g.tracers) { ctx.strokeStyle = 'rgba(' + t.c + ',' + Math.min(1, t.t * 8) + ')'; ctx.lineWidth = t.w; ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.lineTo(t.x2, t.y2); ctx.stroke(); }
  for (const b of g.bolts) {
    for (const [w, c] of [[6, 'rgba(63,160,255,0.5)'], [2, 'rgba(230,250,255,0.95)']]) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
      for (let i = 0; i < b.pts.length - 1; i++) {
        const [x1, y1] = b.pts[i], [x2, y2] = b.pts[i + 1];
        ctx.moveTo(x1, y1);
        for (let j = 1; j < 5; j++) ctx.lineTo(x1 + (x2 - x1) * j / 5 + rand(-9, 9), y1 + (y2 - y1) * j / 5 + rand(-9, 9));
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  for (const m of g.missiles) drawRot(IMG.rocket, m.x, m.y, m.ang + Math.PI / 2, m.small ? 0.45 : 0.6);
  for (const r of g.lobs) {
    const k = Math.min(1, r.t / r.dur), lift = Math.sin(k * Math.PI) * r.arc;
    if (r.kind === 'grenade') {
      circle(r.x, r.y - lift, 7, '#2d3a1e');
      ctx.fillStyle = '#ffcc33'; ctx.fillRect(r.x - 2, r.y - lift - 9, 4, 4);
      ctx.setLineDash([6, 6]); circle(r.tx, r.ty, r.r, null, 'rgba(255,80,40,0.5)', 2); ctx.setLineDash([]);
    } else if (r.kind === 'rocket') drawRot(IMG.rocket, r.x, r.y - lift, r.ang + Math.PI / 2, 0.6);
    else if (r.kind === 'bomb') { circle(r.x + 6, r.ty + 6, 6 * k, 'rgba(0,0,0,0.25)'); ctx.fillStyle = '#2a3036'; ctx.beginPath(); ctx.ellipse(r.x, r.y + lift, 5 + k * 3, 9 + k * 3, 0, 0, 6.283); ctx.fill(); }
    else { circle(r.x, r.y - lift, r.kind === 'mortar' ? 7 : 5, '#1d242b', '#ffb030', 2); if (r.kind === 'mortar') circle(r.tx, r.ty, r.r * k, null, 'rgba(255,80,40,0.35)', 2); }
  }

  for (const u of g.units) if (DEF[u.type].fly && vis(u.x, u.y)) drawUnit(u);
  for (const m of g.marks) {
    const pulse = 0.5 + 0.5 * Math.sin(g.time * 14), k = 1 - m.t / 1.3, rr = (m.boss ? 90 : 60) + 14 * pulse;
    ctx.fillStyle = 'rgba(255,30,30,' + (0.14 + 0.12 * pulse) + ')'; ctx.beginPath(); ctx.ellipse(m.x, m.y, rr, rr * 0.6, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(255,60,60,0.9)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(m.x, m.y, rr, rr * 0.6, 0, 0, 6.283); ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(m.x, m.y, rr * (1 - k), rr * 0.6 * (1 - k), 0, 0, 6.283); ctx.stroke();
    ctx.font = (m.boss ? 64 : 44) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.fillText('💀', m.x, m.y - 26 - 6 * pulse);
  }
  ctx.textAlign = 'center';
  {
    const purse = g.coins + g.carry * SCRAP_VALUE(); let best = null, bc = Infinity;
    const consider = (cx, cy) => { const pd = padAt(cx, cy); if (!pd) return; const left = pd.cost - (g.padPaid.get(ck(cx, cy)) || 0); if (left <= purse && left < bc) { bc = left; best = [cx, cy]; } };
    for (const k of g.livePads || []) { const [cx, cy] = k.split(',').map(Number); consider(cx, cy); }
    for (const cx of SOCKETS) consider(cx, WR);
    g.guide = best && !(cellOf(hs.x) === best[0] && cellOf(hs.y) === best[1]) ? { x: (best[0] + 0.5) * CELL, y: (best[1] + 0.5) * CELL } : null;
    if (g.guide) { const b = Math.abs(Math.sin(g.time * 5)) * 16, gx = g.guide.x, gy = g.guide.y - 46 - b;
      ctx.fillStyle = '#ffd23a'; ctx.strokeStyle = '#5a3a00'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(gx, gy + 22); ctx.lineTo(gx - 18, gy); ctx.lineTo(gx - 7, gy); ctx.lineTo(gx - 7, gy - 18); ctx.lineTo(gx + 7, gy - 18); ctx.lineTo(gx + 7, gy); ctx.lineTo(gx + 18, gy); ctx.closePath(); ctx.stroke(); ctx.fill(); }
  }
  for (const f of g.flyCrates) { const k = Math.min(1, f.t); drawCrate(f.x0 + (f.x1 - f.x0) * k, f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * 160, f.type, 1.3 - 0.2 * k); }
  if (!hs.dead) g.headCrates.forEach((c, i) => drawCrate(hs.x, hs.y - 84 - i * 26 - Math.min(1, c.t * 4) * 6, c.type, 1));
  for (const d of g.dmgNums) {
    if (!vis(d.x, d.y)) continue;
    const pop = d.t < 0.1 ? 0.6 + d.t * 4 : 1;
    ctx.globalAlpha = d.t > 0.45 ? (0.7 - d.t) / 0.25 : 1;
    ctx.font = '900 ' + Math.round((d.crit ? 26 : d.big ? 22 : 15) * pop) + 'px system-ui';
    const txt = (d.crit ? '🔥' : '') + '-' + d.n;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.strokeText(txt, d.x, d.y);
    ctx.fillStyle = d.crit ? '#ffd23a' : d.big ? '#ffcc33' : '#ffffff'; ctx.fillText(txt, d.x, d.y);
  }
  ctx.globalAlpha = 1;

  for (const f of g.fx) {
    if (f.k === 'p') { ctx.globalAlpha = Math.min(1, f.life * 4); ctx.fillStyle = f.c; ctx.fillRect(f.x - f.s / 2, f.y - f.s / 2, f.s, f.s); }
    else if (f.k === 'coinp') {
      ctx.globalAlpha = Math.min(1, f.life * 3); const sq = Math.abs(Math.sin(f.life * 14));
      ctx.fillStyle = '#ffcc33'; ctx.beginPath(); ctx.ellipse(f.x, f.y, 5 * sq + 1, 5, 0, 0, 6.283); ctx.fill();
      ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1; ctx.stroke();
    } else if (f.k === 'fog') {
      if (!vis(f.x, f.y)) continue;
      ctx.globalAlpha = Math.min(0.45, f.life * 0.3);
      const w = 130 * f.s * (1 + (f.age || 0) * 0.5); drawGm('fog', f.x, f.y + w * 0.4, w);
    } else if (f.k === 'pillar') {
      const k = f.t / 1.1, a = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85, wdt = 70 * (k < 0.15 ? 0.5 + k * 3.3 : 1), hgt = 260;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createLinearGradient(f.x - wdt / 2, 0, f.x + wdt / 2, 0);
      gr.addColorStop(0, 'rgba(255,200,40,0)'); gr.addColorStop(0.3, 'rgba(255,210,70,' + 0.55 * a + ')'); gr.addColorStop(0.5, 'rgba(255,250,200,' + 0.9 * a + ')'); gr.addColorStop(0.7, 'rgba(255,210,70,' + 0.55 * a + ')'); gr.addColorStop(1, 'rgba(255,200,40,0)');
      ctx.fillStyle = gr; ctx.fillRect(f.x - wdt / 2, f.y - hgt, wdt, hgt);
      ctx.fillStyle = 'rgba(255,220,90,' + 0.5 * a + ')'; ctx.beginPath(); ctx.ellipse(f.x, f.y, wdt * 0.7, wdt * 0.3, 0, 0, 6.283); ctx.fill();
      ctx.restore();
    } else if (f.k === 'star') {
      const k = f.t / 0.7; ctx.globalAlpha = 1 - k * k;
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(k * 0.6); ctx.scale(0.4 + k, 0.4 + k);
      if (gmOk('star')) ctx.drawImage(GM.star, -48, -48, 96, 96); ctx.restore();
    } else if (f.k === 'smoke') {
      if (!vis(f.x, f.y)) continue;
      ctx.globalAlpha = Math.min(0.55, f.life * 0.8);
      drawRot(f.dust ? SPR.dust : SPR.puff, f.x, f.y, 0, f.s * (1 + (f.age || 0) * 0.9));
    } else if (f.k === 'boom') {
      const dur = f.big ? 0.9 : 0.5, k = f.t / dur, frame = Math.min(4, Math.floor(k * 5));
      ctx.globalAlpha = 1 - k * 0.5;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      circle(f.x, f.y, f.r * (0.4 + 0.7 * k), 'rgba(255,150,40,' + 0.35 * (1 - k) + ')');
      ctx.restore();
      ctx.globalAlpha = 1;
      drawArt('fx_explosion', f.x, f.y + f.r * 0.55, f.r * 3.4, { anim: 'explode', frame: Math.min(11, Math.floor(k * 12)) });
    } else if (f.k === 'ring') {
      const k = f.t / 0.5; ctx.globalAlpha = Math.max(0, 1 - k); circle(f.x, f.y, f.r * k, null, 'rgb(' + f.c + ')', 3);
    }
  }
  ctx.globalAlpha = 1;

  for (const a of g.air) drawAir(a);
  if (g.liftT > 0) {      // the dropship takes off again and flies away
    const k = 1 - g.liftT / 2.2, hx = (HQX + 0.5) * CELL, hy = (HQY + 0.5) * CELL;
    ctx.fillStyle = 'rgba(0,0,0,' + 0.3 * (1 - k) + ')'; ctx.beginPath(); ctx.ellipse(hx + 10 + k * 200, hy + 20, 110 * (1 - k * 0.6), 44 * (1 - k * 0.6), 0, 0, 6.283); ctx.fill();
    ctx.save(); ctx.globalAlpha = Math.max(0, 1 - k * k);
    drawArt('air_gunship', hx + k * k * 420, hy - 30 - k * k * 650, 330 * (1 - 0.35 * k), { anim: 'fly', frame: artFrame('air_gunship', 'fly', g.time) });
    ctx.restore();
  }
  if (g.stage === 'land') {
    const k = Math.max(0, g.landT / 2.6), hx = (HQX + 0.5) * CELL, hy = (HQY + 0.5) * CELL;
    ctx.fillStyle = 'rgba(0,0,0,' + (0.45 - 0.3 * k) + ')'; ctx.beginPath(); ctx.ellipse(hx + 10, hy + 20, 120 - 60 * k, 50 - 25 * k, 0, 0, 6.283); ctx.fill();
    drawArt('air_gunship', hx, hy - 30 - k * k * 700, 330 + 120 * k, { anim: 'fly', frame: artFrame('air_gunship', 'fly', g.time) });
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    circle(hx, hy - 10 - k * k * 700 + 70, 30 + Math.random() * 10, 'rgba(120,200,255,0.5)');
    ctx.restore();
  }

  ctx.textAlign = 'center'; ctx.font = 'bold 18px system-ui';
  for (const t of g.texts) {
    ctx.globalAlpha = Math.max(0, 1 - t.t / 1.3);
    ctx.fillStyle = '#000'; ctx.fillText(t.text, t.x + 1, t.y - t.t * 40 + 2);
    ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y - t.t * 40);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (g.flash > 0) { ctx.fillStyle = 'rgba(255,250,230,' + Math.min(1, g.flash) + ')'; ctx.fillRect(0, HUD_H, W, viewH()); }
  drawOffscreenAlerts();
  for (const c of g.coinsFx) {
    if (c.t < 0) continue;
    const s = worldToScreen(c.wx, c.wy);
    const k = Math.min(1, c.t / 0.6), e = k * k;
    coinIcon(s.x + (W - 112 - s.x) * e, s.y - Math.sin(k * Math.PI) * 40 + (31 - s.y) * e, 8);
  }
  drawNight();
  drawVignette();
  drawSay();
  drawJoystick();
  drawSquadToggle();
  drawHUD();
  { const f = g.xp / xpNeed(); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, HUD_H, W, 8); const gr = ctx.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, '#3fd0ff'); gr.addColorStop(1, '#7dffb0'); ctx.fillStyle = gr; ctx.fillRect(0, HUD_H, W * f, 8);
    ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.fillText('Lv ' + (g.xpLvl + 1), 6, HUD_H + 21); }
  drawBar();
  drawCards();
}

function drawOffscreenAlerts() {
  const top = HUD_H + 14, bot = H - BAR_H - 14;
  const points = [];
  for (const f of g.fences.values()) if (f.hitT > 0) points.push([f.mx, f.my]);
  for (const f of g.lwall || []) if (f.hitT > 0) points.push([f.mx, f.my]);
  for (const s of g.structs.values()) if (s.hitT > 0) points.push([s.x, s.y]);
  for (const a of g.alerts) points.push([a.x, a.y]);
  const shown = [];
  for (const [x, y] of points) {
    const s = worldToScreen(x, y);
    if (s.x > 0 && s.x < W && s.y > HUD_H && s.y < H - BAR_H) continue;
    const ax = clamp(s.x, 18, W - 18), ay = clamp(s.y, top, bot);
    if (shown.some(p => Math.abs(p[0] - ax) < 40 && Math.abs(p[1] - ay) < 40)) continue;
    shown.push([ax, ay]);
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.atan2(s.y - ay, s.x - ax));
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(g.time * 10);
    ctx.fillStyle = '#ff3b3b';
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -11); ctx.lineTo(-8, 11); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  for (const n of g.nests || []) {
    const s = worldToScreen(n.x, n.y);
    if (s.x > 0 && s.x < W && s.y > HUD_H && s.y < H - BAR_H) continue;
    const ax = clamp(s.x, 18, W - 18), ay = clamp(s.y, top, bot);
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.atan2(s.y - ay, s.x - ax));
    ctx.fillStyle = '#b36bff'; ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-7, -9); ctx.lineTo(-7, 9); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  if (g.guide) {
    const gs = worldToScreen(g.guide.x, g.guide.y);
    if (gs.x < 0 || gs.x > W || gs.y < HUD_H || gs.y > H - BAR_H) {
      const ax = clamp(gs.x, 26, W - 26), ay = clamp(gs.y, top + 10, bot - 10), b = Math.sin(g.time * 8) * 4;
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(Math.atan2(gs.y - ay, gs.x - ax)); ctx.translate(b, 0);
      ctx.fillStyle = '#ffd23a'; ctx.strokeStyle = '#5a3a00'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-8, -15); ctx.lineTo(-8, 15); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#ffd23a'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('BUILD', clamp(ax, 30, W - 30), ay + (ay > H / 2 ? -20 : 28));
    }
  }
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
let vigCache = null;
function drawVignette() {
  if (!vigCache || vigCache.w !== W || vigCache.h !== H) {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    const gr = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.hypot(W, H) * 0.56);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
    x.fillStyle = gr; x.fillRect(0, 0, W, H); vigCache = { c, w: W, h: H };
  }
  ctx.drawImage(vigCache.c, 0, 0);
}
function drawJoystick() {
  // the fixed stick in the bottom-left corner is always shown
  const jc = joyCenter(), fx = g.joy && g.joy.fixed;
  circle(jc.x, jc.y, JOY_R, 'rgba(0,0,0,0.22)', 'rgba(255,255,255,' + (fx ? 0.6 : 0.3) + ')', 3);
  let kx = 0, ky = 0;
  if (fx) { kx = g.joy.x - jc.x; ky = g.joy.y - jc.y; const m = Math.hypot(kx, ky); if (m > JOY_R) { kx *= JOY_R / m; ky *= JOY_R / m; } }
  circle(jc.x + kx, jc.y + ky, 22, 'rgba(255,255,255,' + (fx ? 0.6 : 0.35) + ')');
  if (!g.joy || !g.joy.dragged || fx) return;
  const j = g.joy;
  circle(j.sox, j.soy, 50, null, 'rgba(255,255,255,0.35)', 3);
  let dx = j.sx - j.sox, dy = j.sy - j.soy; const m = Math.hypot(dx, dy);
  if (m > 50) { dx *= 50 / m; dy *= 50 / m; }
  circle(j.sox + dx, j.soy + dy, 22, 'rgba(255,255,255,0.45)');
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
  let bx = 160;
  if (g.buff.ammo > 0) { ctx.fillStyle = '#ffcc33'; ctx.fillText('⚡x2 ' + Math.ceil(g.buff.ammo), bx, 30); bx += 58; }
  if (g.buff.power > 0) { ctx.fillStyle = '#3fd0ff'; ctx.fillText('💥x2 ' + Math.ceil(g.buff.power), bx, 30); }
  ctx.textAlign = 'right'; ctx.font = 'bold 20px system-ui';
  ctx.fillStyle = '#ff6b6b'; ctx.fillText('☠ ' + g.kills, W - 150, 34);
  if (g.nests) { ctx.font = 'bold 13px system-ui'; ctx.fillStyle = '#c99bff'; ctx.fillText(g.nests.length ? '☣ ' + g.nests.length + ' nest' + (g.nests.length > 1 ? 's' : '') : '☣ clear', W - 150, 54); ctx.font = 'bold 20px system-ui'; }
  roundRect(W - 132, 12, 120, 38, 10); ctx.fillStyle = 'rgba(255,204,51,0.15)'; ctx.fill();
  coinIcon(W - 112, 31, 12);
  ctx.fillStyle = '#ffcc33'; ctx.fillText(Math.floor(g.coins), W - 22, 39);

  if (g.phase === 'wave') {
    ctx.textAlign = 'center'; ctx.font = 'bold 13px system-ui'; ctx.fillStyle = '#ffb4b4';
    ctx.fillText((g.spawnQueue.length + g.zombies.length) + ' zombies left', W / 2, HUD_H + 20);
  }
  if (g.boss) {
    const b = g.boss;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(60, HUD_H + 28, W - 120, 16);
    ctx.fillStyle = '#c0182a'; ctx.fillRect(62, HUD_H + 30, (W - 124) * Math.max(0, b.hp / b.max), 12);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('IRON BRUTE', W / 2, HUD_H + 40);
  }
  ctx.textAlign = 'center';
  if (g.targeting) {
    ctx.fillStyle = 'rgba(255,204,51,0.95)'; roundRect(40, HUD_H + 52, W - 80, 40, 12); ctx.fill();
    ctx.fillStyle = '#1a1406'; ctx.font = 'bold 16px system-ui';
    ctx.fillText('🎯 Tap the map to call in ' + ABIL[g.targeting].name, W / 2, HUD_H + 78);
    ctx.font = 'bold 12px system-ui'; ctx.fillStyle = '#ffcc33'; ctx.fillText('Tap 📡 again to cancel', W / 2, HUD_H + 108);
  }
  if (g.banner) {
    ctx.globalAlpha = Math.min(1, g.banner.t * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, H * 0.26 - 44, W, 88);
    ctx.font = '900 38px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(g.banner.text, W / 2, H * 0.26 + 4);
    if (g.banner.sub) { ctx.font = 'bold 16px system-ui'; ctx.fillStyle = '#ffcc33'; ctx.fillText(g.banner.sub, W / 2, H * 0.26 + 30); }
    ctx.globalAlpha = 1;
  }
  if (g.stage === 'establish') {
    const sec = Math.max(0, Math.ceil(g.estT));
    pill(establishRect(), '⏱ Horde in ' + (sec < 1e6 ? sec + 's' : '…') + '  ·  ⚔ GO', sec <= 5 && Math.sin(g.time * 12) > 0 ? '#ff5a4a' : '#ff8a3a');
  } else if (g.stage === 'land') {
    ctx.fillStyle = 'rgba(10,12,16,0.7)'; ctx.fillRect(0, H * 0.4 - 30, W, 60);
    ctx.fillStyle = '#ffcc33'; ctx.font = '900 26px system-ui'; ctx.fillText('LANDING…', W / 2, H * 0.4 + 9);
  } else if (g.phase === 'break') {
    pill(startRect(), (g.breakT > 0 ? '⏱ Wave ' + (g.wave + 1) + ' in ' + Math.ceil(g.breakT) + 's' : '⚔ Wave ' + (g.wave + 1)) + '  ·  ▶ GO', '#3fd0ff');
  }
}
function pill(r, text, col) {
  roundRect(r.x, r.y, r.w, r.h, r.h / 2); ctx.fillStyle = 'rgba(8,12,18,0.72)'; ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px system-ui'; ctx.textAlign = 'center'; ctx.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + 5);
}
const startRect = () => ({ x: W / 2 - 115, y: HUD_H + 16, w: 230, h: 40 });
function drawSquadToggle() {
  if (!g.soldiers.length) return;
  const r = squadRect(), guard = g.squadMode !== 'follow';
  roundRect(r.x, r.y, r.w, r.h, 20); ctx.fillStyle = guard ? 'rgba(20,60,30,0.85)' : 'rgba(20,40,70,0.85)'; ctx.fill();
  ctx.strokeStyle = guard ? '#4cd964' : '#3fd0ff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(guard ? '🛡 Guarding base' : '👣 Following you', r.x + r.w / 2, r.y + 25);
}

const BTN = ['recruit', 'power', 'repair', 'support', 'grenade'];
function btnInfo(k) {
  switch (k) {
    case 'recruit': { const max = g.soldiers.length >= maxSoldiers(); return { icon: '👤', label: 'Recruit', cost: max ? null : recruitCost(), max }; }
    case 'power': { const max = g.power >= 12; return { icon: '⚡', label: 'Power', cost: max ? null : powerCost(), max }; }
    case 'repair': { const full = fenceMissing() < 1; return { icon: '🪵', label: 'Repair', cost: full ? 0 : repairCost(), full }; }
    case 'support': return { icon: '📡', label: 'Support', support: true, ready: Object.keys(ABIL).filter(id => !(g.abCd[id] > 0)).length };
    case 'grenade': return { icon: '💣', label: 'Grenade', cost: 0, cd: g.grenadeCd };
  }
}
function drawBar() {
  const y0 = H - BAR_H;
  const fade = ctx.createLinearGradient(0, y0 - 20, 0, H); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = fade; ctx.fillRect(0, y0 - 20, W, BAR_H + 20);
  const bw = W / BTN.length;
  BTN.forEach((k, i) => {
    const info = btnInfo(k);
    const x = i * bw + 4, y = y0 + 8, w = bw - 8, h = BAR_H - 16;
    const locked = g.stage !== 'assault' && (k === 'recruit' || k === 'support');
    const afford = !locked && (k === 'grenade' ? info.cd <= 0 : info.support ? true : (!info.max && !info.full && g.coins >= info.cost));
    const cx = x + w / 2, cy = y + 26, R = 25;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.283);
    ctx.fillStyle = (k === 'support' && g.targeting) ? 'rgba(90,74,16,0.85)' : afford ? 'rgba(30,44,60,0.8)' : 'rgba(16,20,26,0.6)'; ctx.fill();
    ctx.strokeStyle = afford ? (k === 'grenade' ? '#ff8a3d' : k === 'support' ? '#ffcc33' : '#3fd0ff') : 'rgba(255,255,255,0.2)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.globalAlpha = afford ? 1 : 0.55;
    ctx.textAlign = 'center';
    ctx.font = '22px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(info.icon, cx, cy + 8);
    ctx.font = 'bold 13px system-ui';
    if (k === 'grenade') {
      ctx.fillStyle = info.cd > 0 ? '#9aa6b2' : '#ff8a3d';
      if (info.cd > 0) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + 6.283 * (info.cd / 14)); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui'; ctx.fillText(Math.ceil(info.cd), cx, cy + 5); }
    } else if (info.support) { ctx.fillStyle = '#ffcc33'; ctx.fillText(g.targeting ? 'CANCEL' : info.ready + ' ready', x + w / 2, y + 66); }
    else if (info.max) { ctx.fillStyle = '#9aa6b2'; ctx.fillText('MAX', x + w / 2, y + 66); }
    else if (info.full) { ctx.fillStyle = '#4cd964'; ctx.fillText('FULL', x + w / 2, y + 66); }
    else {
      ctx.fillStyle = g.coins >= info.cost ? '#ffcc33' : '#ff6b6b';
      coinIcon(x + w / 2 - 18, y + 61, 6);
      ctx.fillText(info.cost, x + w / 2 + 8, y + 66);
    }
    ctx.globalAlpha = 1;
  });
}

// ---------- menus (build / info / support) ----------
const $ = id => document.getElementById(id);
const sheet = $('sheet');
let sheetTab = 'tower', sheetCtx = null;
function openSheet() { g.uiOpen = true; g.joy = null; sheet.hidden = false; layout(); }
function closeSheet() { sheet.hidden = true; if (g) { g.uiOpen = false; g.sel = null; g.selFence = null; } sheetCtx = null; }
$('sheetClose').onclick = closeSheet;
function cardHTML(icon, name, desc, cost, off, cdText) {
  return '<button class="card' + (off ? ' off' : '') + '"><img alt="" src="' + iconSrc(icon) + '"><span class="nm">' + name + '</span><span class="ds">' + desc + '</span>' +
    '<span class="cost">' + (cost ? '🪙 ' + cost : 'FREE') + '</span>' + (cdText ? '<span class="cdv">' + cdText + '</span>' : '') + '</button>';
}
function openBuild(cx, cy) { sheetCtx = { kind: 'build', cx, cy }; if (!['tower', 'base', 'unit'].includes(sheetTab)) sheetTab = 'tower'; openSheet(); renderBuild(); }
function renderBuild() {
  const sock = isSocket(sheetCtx.cx, sheetCtx.cy);
  if (sock) sheetTab = 'tower';
  const tabs = sock ? [['tower', 'Towers']] : [['tower', 'Towers'], ['base', 'Base'], ['unit', 'Units']];
  $('sheetTitle').textContent = sock ? 'Wall tower socket' : 'Build here';
  $('sheetCoins').textContent = '🪙 ' + Math.floor(g.coins);
  $('sheetTabs').innerHTML = tabs.map(([k, n]) => '<button class="tab' + (k === sheetTab ? ' on' : '') + '" data-tab="' + k + '">' + n + '</button>').join('');
  $('sheetTabs').querySelectorAll('.tab').forEach(b => { b.onclick = () => { sheetTab = b.dataset.tab; renderBuild(); }; });
  const items = Object.entries(DEF).filter(([, d]) => d.cat === sheetTab);
  $('sheetBody').innerHTML = '<div class="cards">' + items.map(([t, d]) => cardHTML(d.icon, d.name, lockedNow(t) ? 'Unlocks when the base is established.' : d.desc, d.cost, g.coins < d.cost || lockedNow(t), lockedNow(t) ? '🔒' : '')).join('') + '</div>';
  $('sheetBody').querySelectorAll('.card').forEach((b, i) => {
    b.onclick = () => {
      const [type, d] = items[i];
      if (lockedNow(type) || g.coins < d.cost) return sfx('deny');
      const { cx, cy } = sheetCtx;
      const dmax = type === 'engineer' ? maxEngineers() : d.max;
      if (dmax && g.units.filter(o => o.type === type).length >= dmax) { floatText((cx + 0.5) * CELL, (cy + 0.5) * CELL, 'Max ' + dmax + ' ' + d.name + 's', '#ff6b6b'); sfx('deny'); closeSheet(); return; }
      if (d.cat === 'unit') deployUnit(type, (cx + 0.5) * CELL, (cy + 0.5) * CELL);
      else placeStruct(type, cx, cy);
      closeSheet();
    };
  });
}
function statRows(o) {
  const d = DEF[o.type], m = lv(o), rows = [['Level', o.lvl + ' / ' + MAX_LVL], ['Health', Math.ceil(o.hp) + ' / ' + Math.round(o.max)]];
  if (d.dmg) rows.push([d.dps ? 'Damage / s' : 'Damage', (isGatling(o) && o.type === 'gun' ? 0.6 * Math.pow(1.15, g.power) * (o.lvl >= 3 ? 1.35 : 1) : d.dmg * m.dmg).toFixed(1) + (d.salvo ? ' × ' + (d.salvo + (o.lvl - 1) * 2) : '') + (d.chain ? ' × ' + (d.chain + o.lvl) : '')]);
  if (d.range) rows.push(['Range', Math.round(d.range * m.range * (d.cat === 'tower' ? radarBonus(o.x, o.y) : 1))]);
  if (d.rate) rows.push(['Fire rate', isGatling(o) ? 'spins up to ' + (3 + DEF.gatling.rate) + ' /s' : d.rate.toFixed(1) + ' /s']);
  if (o.type === 'gun' && o.lvl >= 3) rows.push(['Rockets', 'every 0.9 s']);
  if (d.splash) rows.push(['Splash', d.splash]);
  if (d.radius) rows.push(['Area', Math.round(d.radius * m.range)]);
  if (d.income) rows.push(['Income', d.income * o.lvl + ' / 6s']);
  if (d.regen) rows.push(['Self-repair', o.lvl >= 2 ? d.regen * (o.lvl - 1) + ' /s' : 'from level 2']);
  if (o.type === 'shield') rows.push(['Damage taken', Math.round((0.6 - 0.1 * o.lvl) * 100) + '%']);
  if (o.type === 'radar') rows.push(['Range boost', '+' + Math.round((0.15 + 0.1 * o.lvl) * 100) + '%']);
  if (o.type === 'engineer') {
    rows.push(['Repair', engRate(o) + ' hp/s (walls ' + Math.round(engRate(o) * 1.4) + ')']);
    rows.push(['Job', o.job ? (o.job.kind === 'upgrade' ? 'Upgrading a wall' : o.job.o.key ? (o.job.o.hp <= 0 ? 'Rebuilding a wall' : 'Repairing a wall') : 'Repairing ' + DEF[o.job.o.type].name) : 'Standing by']);
    rows.push(['Wall upgrades', 'Between waves, −20% cost, keeps ' + ENG_RESERVE + ' coins spare']);
    if (o.built) rows.push(['Walls upgraded', o.built]);
  }
  if (o.type === 'cleanser') rows.push(['Clears blight', (4 + 3 * o.lvl) + ' depth/s in range']);
  if (o.type === 'core') rows.push(['Tower fire rate', '+' + Math.round((0.2 + 0.05 * o.lvl) * 100) + '% nearby']);
  if (o.type === 'bunker') {
    const ss = soldierStats();
    rows.push(['Garrison', (o.crew || 0) + ' / ' + bunkerCap(o) + ' soldiers']);
    rows.push(['Range', Math.round(ss.range + 90) + ' (+90)']);
    rows.push(['Damage', (ss.dmg * 1.25 * (1 + 0.15 * (o.lvl - 1))).toFixed(1) + ' × ' + (o.crew || 0) + ' guns']);
    if (!g.soldiers.length) rows.push(['Tip', 'Recruit soldiers to fill it']);
    else if (g.squadMode === 'follow') rows.push(['Tip', 'Switch the squad to Guard to garrison']);
  }
  if (o.dmgDone) rows.push([o.type === 'core' ? 'Coins made' : o.type === 'engineer' ? 'Health repaired' : 'Total damage', Math.round(o.dmgDone)]);
  return rows;
}
function openHQ() { sheetCtx = { kind: 'hq' }; openSheet(); renderHQ(); }
function renderHQ() {
  const n = hqLvl(), next = HQ_FLOORS[n + 1];
  $('sheetTitle').textContent = 'Command Center';
  $('sheetCoins').textContent = '🪙 ' + Math.floor(g.coins);
  $('sheetTabs').innerHTML = '';
  const built = HQ_FLOORS.slice(2, n + 1).map(F => '<div class="info-desc">✅ <b>' + F.name + '</b>: ' + F.desc + '</div>').join('');
  $('sheetBody').innerHTML = '<div class="info"><div style="font-size:64px;width:96px;text-align:center">🏢</div><div class="st">' +
    [['Floors', n + ' / 4'], ['HQ lives', Math.ceil(g.base.hp) + ' / ' + g.base.max], ['Squad', g.soldiers.length + ' / ' + maxSoldiers()], ['Engineers', 'up to ' + maxEngineers()]].map(([k, v]) => '<span>' + k + '</span><span>' + v + '</span>').join('') + '</div></div>' +
    built + (next ? '<div class="info-desc">Next floor, <b>' + next.name + '</b>: ' + next.desc + '</div>' : '<div class="info-desc">All floors built.</div>') +
    '<div class="acts"><button class="btn gold" id="hqUpBtn"' + (next ? '' : ' disabled') + '>' + (next ? '⬆ Build ' + next.name + ' · 🪙 ' + next.cost : 'Fully built') + '</button></div>';
  $('hqUpBtn').onclick = () => { if (next && g.coins >= next.cost) { buildHQFloor(); renderHQ(); } else sfx('deny'); };
}
function openInfo(o) { sheetCtx = { kind: 'info', o }; g.sel = o; openSheet(); renderInfo(); }
function renderInfo() {
  const o = sheetCtx.o, d = DEF[o.type];
  $('sheetTitle').textContent = levelName(o);
  const icon = isGatling(o) ? DEF.gatling.icon : d.icon;
  const nextName = o.lvl < MAX_LVL && levelName(o, o.lvl + 1) !== levelName(o) ? levelName(o, o.lvl + 1) : null;
  $('sheetCoins').textContent = '🪙 ' + Math.floor(g.coins);
  $('sheetTabs').innerHTML = '';
  const up = o.lvl < MAX_LVL ? upgradeCost(o) : null;
  $('sheetBody').innerHTML = '<div class="info"><img alt="" src="' + iconSrc(icon) + '"><div class="st">' +
    statRows(o).map(([k, v]) => '<span>' + k + '</span><span>' + v + '</span>').join('') + '</div></div>' +
    '<div class="info-desc">' + d.desc + '</div>' +
    '<div class="acts"><button class="btn gold" id="upBtn"' + (up === null ? ' disabled' : '') + '>' + (up === null ? 'Max level' : '⬆ ' + (nextName ? 'To ' + nextName : 'Upgrade') + ' · 🪙 ' + up) + '</button>' +
    '<button class="btn alt" id="sellBtn">' + (d.cat === 'unit' ? 'Dismiss' : 'Sell') + ' +' + sellValue(o) + '</button></div>';
  if (o.type === 'engineer') {
    $('sheetBody').insertAdjacentHTML('beforeend', '<div class="acts" style="padding-top:0"><button class="btn alt" id="engAutoBtn">Auto-upgrade walls: ' + (g.engAuto ? 'ON' : 'OFF') + '</button></div>');
    $('engAutoBtn').onclick = () => { g.engAuto = !g.engAuto; save.engAuto = g.engAuto; persist(); renderInfo(); };
  }
  $('upBtn').onclick = () => { if (o.lvl < MAX_LVL && g.coins >= upgradeCost(o)) { upgrade(o); g.sel = o; renderInfo(); } else sfx('deny'); };
  $('sellBtn').onclick = () => { sell(o); closeSheet(); };
}
function openFence(f) { sheetCtx = { kind: 'fence', f }; g.selFence = f; openSheet(); renderFence(); }
function renderFence() {
  const f = sheetCtx.f, T = FENCE_TIERS[f.tier];
  const all = [...g.fences.values()], below = all.filter(e => e.tier < 3);
  const allCost = below.reduce((n, e) => n + fenceUpCost(e), 0);
  const nextName = f.tier < 3 ? FENCE_TIERS[f.tier + 1].name : null;
  $('sheetTitle').textContent = T.name;
  $('sheetCoins').textContent = '🪙 ' + Math.floor(g.coins);
  $('sheetTabs').innerHTML = '';
  const rows = [['Level', f.tier + ' / 3'], ['Health', Math.ceil(Math.max(0, f.hp)) + ' / ' + f.max], ['Sections', all.length + ' (' + all.filter(e => e.tier === 3).length + ' reinforced, ' + all.filter(e => e.tier === 2).length + ' solid)']];
  if (f.tier === 3) rows.push(['Self-repair', Math.round(FENCE_TIERS[3].regen * 100) + '% / s when not hit']);
  if (nextName) rows.push(['Next', nextName + ' · ' + Math.round(FENCE_TIERS[f.tier + 1].hpMul / T.hpMul * 10) / 10 + '× health' + (f.tier + 1 === 3 ? ', self-repair' : '')]);
  $('sheetBody').innerHTML = '<div class="info"><img alt="" src="' + iconSrc('struct_wall') + '"><div class="st">' + rows.map(([k, v]) => '<span>' + k + '</span><span>' + v + '</span>').join('') + '</div></div>' +
    '<div class="info-desc">Wooden palisade → solid steel wall → reinforced wall that repairs itself. Upgrading all sections also makes new ground you add start at the highest level you reached.</div>' +
    '<div class="acts"><button class="btn gold" id="fUp"' + (nextName ? '' : ' disabled') + '>' + (nextName ? '⬆ This section · 🪙 ' + fenceUpCost(f) : 'Max level') + '</button>' +
    '<button class="btn" id="fAll"' + (below.length ? '' : ' disabled') + '>' + (below.length ? '⬆ All ' + below.length + ' · 🪙 ' + allCost : 'All maxed') + '</button></div>';
  $('fUp').onclick = () => { if (!nextName || !spend(fenceUpCost(f))) return sfx('deny'); upgradeFence(f); sfx('build'); floatText(f.mx, f.my - 20, FENCE_TIERS[f.tier].name, '#3fd0ff'); renderFence(); };
  $('fAll').onclick = () => {
    if (!below.length) return sfx('deny');
    // raise every section one level; the cheapest ones first if coins run short
    const list = below.slice().sort((a, b) => a.tier - b.tier);
    let done = 0;
    for (const e of list) { const c = fenceUpCost(e); if (g.coins < c) break; g.coins -= c; upgradeFence(e); done++; }
    if (!done) return sfx('deny');
    g.fenceTier = Math.max(g.fenceTier || 1, Math.min(...[...g.fences.values()].map(e => e.tier)));
    sfx('build'); floatText(g.hero.x, g.hero.y - 40, done + ' wall sections upgraded', '#3fd0ff'); renderFence();
  };
}
function openSupport() { sheetCtx = { kind: 'support' }; if (sheetTab !== 'air' && sheetTab !== 'special') sheetTab = 'air'; openSheet(); renderSupport(); }
function renderSupport() {
  const tabs = [['air', 'Air Support'], ['special', 'Special Attacks']];
  $('sheetTitle').textContent = 'Call in support';
  $('sheetCoins').textContent = '🪙 ' + Math.floor(g.coins);
  $('sheetTabs').innerHTML = tabs.map(([k, n]) => '<button class="tab' + (k === sheetTab ? ' on' : '') + '" data-tab="' + k + '">' + n + '</button>').join('');
  $('sheetTabs').querySelectorAll('.tab').forEach(b => { b.onclick = () => { sheetTab = b.dataset.tab; renderSupport(); }; });
  const ids = sheetTab === 'air' ? AIR_IDS : SPECIAL_IDS;
  $('sheetBody').innerHTML = '<div class="cards">' + ids.map(id => { const a = ABIL[id], cd = g.abCd[id] || 0; return cardHTML(a.icon, a.name, a.desc, a.cost, g.coins < a.cost || cd > 0, cd > 0 ? Math.ceil(cd) + 's' : ''); }).join('') + '</div>';
  $('sheetBody').querySelectorAll('.card').forEach((b, i) => {
    b.onclick = () => {
      const id = ids[i], a = ABIL[id];
      if ((g.abCd[id] || 0) > 0 || g.coins < a.cost) return sfx('deny');
      g.targeting = id; closeSheet();
    };
  });
}

// ---------- input ----------
function toScreen(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
}
canvas.addEventListener('pointerdown', e => {
  audioInit();
  if (state !== 'play' || g.uiOpen) return;
  e.preventDefault();
  const p = toScreen(e);
  if (g.cardPick) { for (let i = 0; i < 3; i++) { const r = cardRect(i); if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) { pickCard(i); return; } } return; }
  if (p.y > H - BAR_H) {
    const i = Math.floor(p.x / (W / BTN.length));
    if (BTN[i]) tryBuy(BTN[i]);
    return;
  }
  if (g.cardPick) { for (let i = 0; i < 3; i++) { const r = cardRect(i); if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) { pickCard(i); return; } } return; }
  if (g.stage === 'establish' && !g.targeting) {
    const r = establishRect();
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) { establishBase(); return; }
  }
  if (g.stage === 'assault' && g.phase === 'break' && !g.targeting) {
    const r = startRect();
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) { startWave(); return; }
  }
  if (p.y < HUD_H) return;
  if (g.soldiers.length) {
    const r = squadRect();
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) {
      g.squadMode = g.squadMode === 'follow' ? 'guard' : 'follow'; save.squadMode = g.squadMode; persist(); sfx('buy');
      floatText(g.hero.x, g.hero.y - 40, g.squadMode === 'follow' ? 'Squad: follow me' : 'Squad: guard the base', '#4cd964');
      return;
    }
  }
  const jc = joyCenter();
  if (Math.hypot(p.x - jc.x, p.y - jc.y) < JOY_R + 30) {   // the fixed stick: movement only, never a tap
    g.joy = { id: e.pointerId, fixed: true, sox: jc.x, soy: jc.y, sx: p.x, sy: p.y, ox: jc.x, oy: jc.y, x: p.x, y: p.y, t: 0, dragged: true };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    return;
  }
  const w = screenToWorld(p.x, p.y);
  g.joy = { id: e.pointerId, sox: p.x, soy: p.y, sx: p.x, sy: p.y, ox: p.x, oy: p.y, x: p.x, y: p.y, t: performance.now(), wx: w.x, wy: w.y, dragged: false };
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
});
canvas.addEventListener('pointermove', e => {
  if (!g || !g.joy || e.pointerId !== g.joy.id) return;
  const p = toScreen(e);
  g.joy.sx = p.x; g.joy.sy = p.y; g.joy.x = p.x; g.joy.y = p.y;
  if (!g.joy.fixed && Math.hypot(p.x - g.joy.sox, p.y - g.joy.soy) > TAP_MOVE) g.joy.dragged = true;
});
const endPointer = e => {
  if (!g || !g.joy || e.pointerId !== g.joy.id) return;
  const j = g.joy; g.joy = null;
  if (state === 'play' && !j.fixed && !j.dragged && performance.now() - j.t < TAP_MS) handleTap(j.wx, j.wy);
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', () => { if (g) g.joy = null; });

// ---------- screens ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id);
  $('pauseBtn').style.display = id ? 'none' : 'block';
  if (id) closeSheet();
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
function campSnapshot(nextLevel) {
  return {
    level: nextLevel, coins: Math.floor(g.coins), power: g.power, soldiers: g.soldiers.length, hqLvl: hqLvl(),
    owned: [...g.owned], fenceTier: g.fenceTier || 1, fences: [...g.fences.values()].filter(f => f.tier > 1).map(f => [f.key, f.tier]),
    structs: [...g.structs.values()].map(s => ({ type: s.type, cx: s.cx, cy: s.cy, lvl: s.lvl, invested: s.invested })),
    units: g.units.filter(u => !u.temp).map(u => ({ type: u.type, hx: u.hx, hy: u.hy, lvl: u.lvl, invested: u.invested })),
  };
}
function applyCamp(c) {
  g.coins = c.coins; g.power = c.power;
  g.hqLvl = c.hqLvl || 1; g.base.max = g.base.hp = hqLives();
  g.fenceTier = c.fenceTier || 1; g.owned = new Set(c.owned.filter(k => +k.split(',')[1] >= WR)); g.fences = new Map(); rebuildFences();
  for (const [k, t] of c.fences || []) { const f = g.fences.get(k); if (f) { f.tier = t; f.max = f.hp = fenceMaxFor(t); } }
  for (const k of [...g.loot.keys()]) if (g.owned.has(k)) g.loot.delete(k);
  for (let i = 0; i < c.soldiers; i++) g.soldiers.push(newSoldier(i, g.hero.x, g.hero.y));
  for (const t of c.structs) {
    if (t.type === 'gatling') { t.type = 'gun'; t.lvl = Math.max(2, t.lvl); }
    const st = placeStruct(t.type, t.cx, t.cy, true, true); if (!st) continue;
    st.lvl = t.lvl; st.max = DEF[t.type].hp * lv(st).hp; st.hp = st.max; st.invested = t.invested;
  }
  for (const t of c.units) { const u = deployUnit(t.type, t.hx, t.hy, { free: true, quiet: true, lvl: t.lvl }); u.invested = t.invested; u.temp = false; u.life = undefined; }
  g.banner = { text: 'LEVEL ' + g.level, sub: 'Your base is back · ' + g.structs.size + ' buildings, ' + (g.soldiers.length + 1) + ' in your squad', t: 2.8 };
}
function startLevel(L) {
  newGame(L);
  if (save.camp && save.camp.level === L) applyCamp(save.camp);
  const need = Math.min(16 + 2 * L, 60);
  g.minTiles = Math.min(need, Math.max(12, g.owned.size)); if (g.owned.size < need) g.minTiles = need;
  g.maxTiles = Math.min(110, Math.max(need + 12, g.owned.size + 6)); g.targetTiles = g.minTiles;
  g.landSub = g.banner && g.banner.sub && g.banner.sub.startsWith('Your base is back') ? g.banner.sub : null; g.banner = null;
  state = 'play'; show(null);
}
function levelWon() {
  { const c = (g.carry + g.scrap.length) * SCRAP_VALUE(); g.coins += c; g.earned += c; g.carry = 0; g.scrap = []; }
  state = 'win'; g.dmgNums = []; g.texts = [];
  const stars = g.base.hp >= g.base.max ? 3 : g.base.hp >= 5 ? 2 : 1;
  save.stars[g.level] = Math.max(save.stars[g.level] || 0, stars);
  save.unlocked = Math.max(save.unlocked, g.level + 1);
  save.best = Math.max(save.best, g.level);
  const bonus = 50 + 25 * g.level;
  g.coins += bonus;
  save.camp = campSnapshot(g.level + 1);
  persist();
  $('winStars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  $('winText').textContent = g.kills + ' zombies down · +' + bonus + ' coins bonus. Your base (' + g.owned.size + ' tiles, ' + g.structs.size + ' buildings, ' + g.units.filter(u => !u.temp).length + ' units), squad and coins carry over to level ' + (g.level + 1) + '.';
  sfx('win');
  // pull the camera back over the whole base before the results
  if (TEST && !window.__outro) show('win');
  else { g.outro = { t: 0, z0: ZOOM, x0: g.cam.x, y0: g.cam.y }; setTimeout(() => { if (state === 'win') show('win'); }, 2600); }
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
function toMenu() {
  state = 'menu'; buildLevels();
  $('playBtn').textContent = (save.camp && save.camp.level === save.unlocked ? 'Continue · level ' : 'Play level ') + save.unlocked;
  $('freshBtn').hidden = !save.camp; $('freshBtn').textContent = 'Start a new base'; freshArmed = false;
  show('menu');
}
let freshArmed = false;
$('freshBtn').onclick = () => {
  if (!freshArmed) { freshArmed = true; $('freshBtn').textContent = 'Tap again to wipe your base'; return; }
  save.camp = null; persist(); toMenu();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
window.androidBack = () => {
  if (g && g.uiOpen) { closeSheet(); return true; }
  if (g && g.targeting) { g.targeting = null; return true; }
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
  // one bad frame must never freeze the game: log it and keep going
  try { if (state === 'play' && !g.uiOpen && !g.cardPick) update(dt); } catch (e) { console.error(e); if (TEST) window.__frameErrors = (window.__frameErrors || 0) + 1; }
  if (g && g.outro && state === 'win') {
    const o = g.outro; o.t = Math.min(1, o.t + dt / 2.2); const k = o.t * o.t * (3 - 2 * o.t);
    const target = Math.min(W / (baseRadius() * 2.4), viewH() / (baseRadius() * 2.4), BASE_ZOOM);
    ZOOM = o.z0 + (target - o.z0) * k; g.cam.x = o.x0 + ((HQX + 0.5) * CELL - o.x0) * k; g.cam.y = o.y0 + ((HQY + 0.5) * CELL - o.y0) * k;
  } else if (ZOOM !== BASE_ZOOM && state === 'play') ZOOM = BASE_ZOOM;
  try { if (g) draw(); } catch (e) { console.error(e); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; if (TEST) window.__frameErrors = (window.__frameErrors || 0) + 1; }
  if (g && g.uiOpen && sheetCtx && sheetCtx.kind === 'info' && sheetCtx.o.hp <= 0) closeSheet();
  requestAnimationFrame(frame);
}

if (TEST) {
  window.__lg = {
    get g() { return g; }, DEF, ABIL, establishBase, handleTap, kill, dropCrate, startWave, startLevel: L => { startLevel(L); if (window.__skipLand !== false) g.stage = 'assault'; }, rebuildFences, newSoldier, blightAt, cleanBlight, placeNests, get bDepth() { return bDepth; }, BC, BGW, screenToWorld, worldToScreen, get H() { return H; }, get scale() { return scale; }, placeStruct, deployUnit, castAbility, spawnZombie, upgrade, update, dropPickup, openBuild, openSupport, openInfo, closeSheet, draw,
    step(sec) { for (let i = 0; i < sec * 30; i++) update(1 / 30); },
  };
}

loadAll().then(() => {
  buildSprites(); buildChars();
  layout();
  newGame(save.unlocked);
  toMenu();
  requestAnimationFrame(frame);
});
})();
