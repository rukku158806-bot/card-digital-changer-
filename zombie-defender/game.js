/* Last Gate Defender — offline zombie base defence for phones.
   Loop: shoot the horde coming down the road → grab the coins they drop →
   walk onto the glowing build pad → your coins fly in and the next piece of the base pops up.
   Sound is synthesized with WebAudio (no files). */
(() => {
'use strict';

// ---------- world layout ----------
const W = 540;                       // logical canvas width
let ZOOM = (() => { try { const z = +localStorage.getItem('lg_zoom'); return z >= 0.55 && z <= 1.15 ? z : 0.8; } catch (e) { return 0.8; } })();   // pinch or mouse wheel to change
const WW = 1800, WH = 2600;          // core area (base, roads)
// the playable world reaches well past the core on every side
const MX0 = -1700, MY0 = -1900, MX1 = 3500, MY1 = 3300;
const BGS = 0.65;                    // the ground picture is drawn at this scale (keeps it small enough for phones)
const C = { x0: 600, x1: 1200, y0: 1680, y1: 2240, t: 30 };   // walled compound
const MAINBOX = C;
const HQ = { x: 900, y: 2090 };
// three ways in: a gate opening on the north, west and east walls
const GATES = {
  N: { id: 'N', x: 850, y: 1680, w: 100, h: 30, horiz: true, out: [900, 1646], inn: [900, 1770], pad: [900, 1790] },
  W: { id: 'W', x: 600, y: 1900, w: 30, h: 100, horiz: false, out: [566, 1950], inn: [690, 1950], pad: [690, 1950] },
  E: { id: 'E', x: 1170, y: 1900, w: 30, h: 100, horiz: false, out: [1234, 1950], inn: [1110, 1950], pad: [1110, 1950] },
};
const MAIN_GATES = ['N', 'W', 'E'];
// the road network: entrances on the map edge, forks and crossings, all ending at one of the three gates.
// every wave picks random entrances and every zombie picks a random branch at each fork.
const NODES = {
  eN: [900, MY0 - 60], eNW: [MX0 - 60, 300], eNE: [MX1 + 60, 180], eW: [MX0 - 60, 1250], eE: [MX1 + 60, 1150], eSW: [MX0 - 60, 2600], eSE: [MX1 + 60, 2650],
  A: [600, 450], B: [1200, 520], H: [900, 1080], M: [900, 1400], Wh: [300, 1500], Eh: [1500, 1450], SWh: [330, 2200], SEh: [1480, 2230],
  gN: [900, 1636], gW: [556, 1950], gE: [1244, 1950],
};
const EDGES = [
  ['eN', 'A', [[1000, -380], [800, 150]], 1], ['eN', 'B', [[1000, -380], [1000, 180]], 1], ['eNW', 'A', [[-150, 420], [300, 380]]], ['eNE', 'B', [[1950, 120], [1550, 300]]],
  ['A', 'H', [[560, 800], [780, 950]]], ['B', 'H', [[1240, 850], [1020, 960]]], ['A', 'Wh', [[380, 900]], 1], ['B', 'Eh', [[1450, 950]], 1],
  ['H', 'M', []], ['M', 'gN', []], ['Wh', 'M', [[560, 1300]], 1], ['Eh', 'M', [[1240, 1290]], 1],
  ['eNW', 'Wh', [[-150, 420], [120, 800]], 1], ['eNE', 'Eh', [[1950, 120], [1700, 800]], 1], ['A', 'B', [[900, 600]], 1],
  ['eW', 'Wh', [[-200, 1180], [150, 1300]]], ['eE', 'Eh', [[2000, 1240], [1650, 1200]]],
  ['Wh', 'gW', [[260, 1800], [420, 1950]]], ['Eh', 'gE', [[1600, 1750], [1380, 1950]]],
  ['eSW', 'SWh', [[-150, 2560], [150, 2430]]], ['SWh', 'gW', [[430, 1990]]], ['eSE', 'SEh', [[1950, 2620], [1650, 2450]]], ['SEh', 'gE', [[1370, 2000]]],
].map(([a, b, via, opt], i) => ({ i, a, b, opt: !!opt, pts: [NODES[a], ...via, NODES[b]] }));
// optional roads come and go: each game starts with its own layout, and every few waves the roads shift
const edgeOn = e => !e.opt || g.edgeOn.has(e.i);
const GATE_NODE = { gN: 'N', gW: 'W', gE: 'E' };
const ENTRANCES = ['eN', 'eNW', 'eNE', 'eW', 'eE', 'eSW', 'eSE'];
const ENT_NAME = { eN: 'NORTH', eNW: 'NORTH-WEST', eNE: 'NORTH-EAST', eW: 'WEST', eE: 'EAST', eSW: 'SOUTH-WEST', eSE: 'SOUTH-EAST' };
// can a zombie standing on this node still reach a gate on an open side?
function reaches(n, sides) { return GATE_NODE[n] ? sides.includes(GATE_NODE[n]) : EDGES.some(e => e.a === n && edgeOn(e) && reaches(e.b, sides)); }
// a random walk from an entrance to an open gate
function randomPath(ent) {
  let n = ent; const pts = [NODES[n]], used = [];
  while (!GATE_NODE[n]) {
    const outs = EDGES.filter(e => e.a === n && edgeOn(e) && reaches(e.b, g.routes));
    if (!outs.length) break;
    const e = outs[Math.floor(Math.random() * outs.length)]; used.push(e.i);
    pts.push(...e.pts.slice(1)); n = e.b;
  }
  return { pts, gate: GATE_NODE[n] || 'N', used };
}
// the edges a horde from these entrances might walk this wave
function liveEdges(ents) {
  const out = new Set(), walk = n => { for (const e of EDGES) if (e.a === n && edgeOn(e) && reaches(e.b, g.routes) && !out.has(e.i)) { out.add(e.i); walk(e.b); } };
  ents.forEach(walk); return out;
}
const ROUTE_NAME = { N: 'NORTH', W: 'WEST', E: 'EAST' };
const roadsValid = () => reaches('eN', ['N']) && g.ents.every(e => reaches(e, g.routes)) && ENTRANCES.every(e => reaches(e, ['N', 'W', 'E']));
function randomRoads() {
  const opt = EDGES.filter(e => e.opt);
  for (let k = 0; k < 80; k++) { g.edgeOn = new Set(opt.filter(() => Math.random() < 0.6).map(e => e.i)); if (roadsValid()) return; }
  g.edgeOn = new Set(opt.map(e => e.i));
}
// one road caves in, another opens up
function shiftRoads() {
  const opt = EDGES.filter(e => e.opt);
  for (let k = 0; k < 60; k++) {
    const on = opt.filter(e => g.edgeOn.has(e.i)), off = opt.filter(e => !g.edgeOn.has(e.i));
    if (!on.length || !off.length) return false;
    const a = on[Math.floor(Math.random() * on.length)], b = off[Math.floor(Math.random() * off.length)];
    g.edgeOn.delete(a.i); g.edgeOn.add(b.i);
    if (roadsValid()) { g.roadNew = b.i; g.roadT = g.time; buildBackground(); for (const c of pathPoints(b.pts, 50)) g.fx.push({ k: "dust", x: c.x, y: c.y, t: 0, life: 0.9 }); return true; }
    g.edgeOn.add(a.i); g.edgeOn.delete(b.i);
  }
  return false;
}
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// the wall is built from sections; every one starts as burning rubble
const SECTIONS = [
  { id: 'wTL1', side: 'top', x: 600, y: 1680, w: 125, h: 30 }, { id: 'wTL2', side: 'top', x: 725, y: 1680, w: 125, h: 30 },
  { id: 'wTR1', side: 'top', x: 950, y: 1680, w: 125, h: 30 }, { id: 'wTR2', side: 'top', x: 1075, y: 1680, w: 125, h: 30 },
  { id: 'wL1', side: 'left', x: 600, y: 1710, w: 30, h: 190 }, { id: 'wL2', side: 'left', x: 600, y: 2000, w: 30, h: 210 },
  { id: 'wR1', side: 'right', x: 1170, y: 1710, w: 30, h: 190 }, { id: 'wR2', side: 'right', x: 1170, y: 2000, w: 30, h: 210 },
  { id: 'wB1', side: 'bottom', x: 600, y: 2210, w: 300, h: 30 }, { id: 'wB2', side: 'bottom', x: 900, y: 2210, w: 300, h: 30 },
  // the south yard: these only exist once you expand the base
  { id: 'wL3', side: 'left', x: 600, y: 2210, w: 30, h: 280, ext: true }, { id: 'wR3', side: 'right', x: 1170, y: 2210, w: 30, h: 280, ext: true },
];
let EXP_Y1 = 2520;                      // the compound's south edge after expanding
const SEC = Object.fromEntries(SECTIONS.map(q => [q.id, q]));
function placeSections() {           // where a zombie stands outside a hole, and where it steps in to
  for (const q of SECTIONS) placeSection(q);
  CORNERS = [[C.x0 - 48, C.y0 - 48], [C.x1 + 48, C.y0 - 48], [C.x1 + 48, C.y1 + 48], [C.x0 - 48, C.y1 + 48]];
}
function placeSection(q) {
  const C = q.box || MAINBOX;
  const cx = q.x + q.w / 2, cy = q.y + q.h / 2;
  if (q.side === 'top') { q.out = [cx, C.y0 - 32]; q.inn = [cx, C.y0 + 70]; q.pad = [cx, C.y0 + 65]; }
  if (q.side === 'left') { q.out = [C.x0 - 32, cy]; q.inn = [C.x0 + 70, cy]; q.pad = [C.x0 + 65, cy]; }
  if (q.side === 'right') { q.out = [C.x1 + 32, cy]; q.inn = [C.x1 - 70, cy]; q.pad = [C.x1 - 65, cy]; }
  if (q.side === 'bottom') { q.out = [cx, C.y1 + 32]; q.inn = [cx, C.y1 - 70]; q.pad = [cx, C.y1 - 65]; }
}
let CORNERS = [];
const secLive = q => q.ob ? true : !q.ext || (g && g.expanded);
placeSections();
const POSTS = [[860, 1820], [940, 1820], [700, 1915], [1100, 1915], [900, 1860], [700, 1990], [1100, 1990], [900, 1950],
  [690, 1770], [1110, 1770], [690, 2120], [1110, 2120], [760, 2455], [1040, 2455]];
const BARRACKS2 = { x: 900, y: 2400 };
const OSLOT = [[-38, 50], [38, 50], [-38, -42], [38, -42]];   // forward squad posts, around an outpost's centre
const HSLOT = [[-140, 80], [140, 80], [-140, -70], [140, -70], [-220, 10], [220, 10], [-60, 120], [60, 120], [-260, 120], [260, 120], [-260, -110], [260, -110]];   // home base squad posts
const squadSize = o => Math.min(HSLOT.length, (o.squad ? 4 + (o.lvl >= 3 ? 2 : 0) + (inNet(o) ? 2 : 0) : 2) + (o.extraSq || 0));   // every base has 2 guards for free; a linked base gets 2 more soldiers
const HELP_R = 1300;   // how far a base's spare soldiers go to help another base
// half of a base's squad (and its hero) never leaves it
const staysHome = (s, B) => s.chief || s.k < Math.max(2, Math.ceil(squadSize(B) / 2));
const WALL_HP = [0, 320, 600, 900], WALL_NAME = ['', 'Wall', 'Steel Walls', 'Spiked Walls'];
const TEST = /[?&]test\b/.test(location.search);
const wallStep = (id, cost) => ({ id, kind: 'wall', get x() { return SEC[id].pad[0]; }, get y() { return SEC[id].pad[1]; }, cost, name: 'Wall' });
const gateStep = (gid, cost, route) => ({ id: 'gate' + gid, kind: 'gate', gid, route, x: GATES[gid].pad[0], y: GATES[gid].pad[1], cost, name: 'Barricade' });
// build order: the next two pads glow at a time
const STEPS = [
  { id: 't1', kind: 'tower', type: 'gun', x: 780, y: 1850, cost: 15, name: 'Machine Gun' },
  wallStep('wTL2', 10), wallStep('wTR1', 10),
  { id: 't2', kind: 'tower', type: 'gun', x: 1020, y: 1850, cost: 25, name: 'Machine Gun' },
  wallStep('wTL1', 15), wallStep('wTR2', 15),
  gateStep('N', 40),
  wallStep('wL1', 20), wallStep('wR1', 20),
  { id: 'squad', kind: 'squad', x: 770, y: 2060, cost: 50, name: 'Squad' },
  gateStep('W', 40, 'W'), wallStep('wL2', 25),
  gateStep('E', 40, 'E'), wallStep('wR2', 25),
  wallStep('wB1', 25), wallStep('wB2', 25),
  { id: 'table', kind: 'table', x: 1030, y: 2055, cost: 70, name: 'Weapon Table' },
  { id: 't3', kind: 'tower', type: 'laser', x: 520, y: 1600, cost: 110, name: 'Laser Tower' },
  { id: 't4', kind: 'tower', type: 'missile', x: 1280, y: 1600, cost: 140, name: 'Missile Tower' },
  { id: 'kennel', kind: 'kennel', x: 680, y: 2150, cost: 120, name: 'Dog Kennel' },
  { id: 'egate', kind: 'egate', x: 900, y: 1790, cost: 140, name: 'Electric Gates' },
  { id: 'sn1', kind: 'tower', type: 'sniper', x: 680, y: 1780, cost: 170, name: 'Sniper Nest' },
  { id: 't5', kind: 'tower', type: 'tesla', x: 720, y: 1530, cost: 180, name: 'Tesla Tower' },
  { id: 'sl1', kind: 'tower', type: 'light', x: 700, y: 1960, cost: 90, name: 'Searchlight' },
  { id: 'sl2', kind: 'tower', type: 'light', x: 1100, y: 1940, cost: 90, name: 'Searchlight' },
  { id: 't6', kind: 'tower', type: 'gun', x: 1080, y: 1530, cost: 200, name: 'Machine Gun' },
  { id: 'sn2', kind: 'tower', type: 'sniper', x: 1100, y: 1780, cost: 220, name: 'Sniper Nest' },
  { id: 'wallL2', kind: 'wallup', lvl: 2, x: 820, y: 2160, cost: 160, name: 'Steel Walls' },
  { id: 'expand', kind: 'expand', x: 900, y: 2165, cost: 240, name: 'Expand Base' },
  wallStep('wL3', 30), wallStep('wR3', 30),
  { id: 'barracks2', kind: 'squad2', x: BARRACKS2.x, y: BARRACKS2.y, cost: 180, name: 'Barracks' },
  { id: 'mortar', kind: 'tower', type: 'mortar', x: 900, y: 2300, cost: 260, name: 'Mortar Team' },
  { id: 't7', kind: 'tower', type: 'gun', x: 720, y: 2320, cost: 160, name: 'Machine Gun' },
  { id: 't8', kind: 'tower', type: 'gun', x: 1080, y: 2320, cost: 160, name: 'Machine Gun' },
  { id: 'wallL3', kind: 'wallup', lvl: 3, x: 980, y: 2160, cost: 300, name: 'Spiked Walls' },
];
// saved games point at steps by their old position, so keep that list before moving the squad up behind the north gate
const STEPS_SAVED = STEPS.slice();
STEPS.splice(STEPS.findIndex(q => q.id === 'gateN') + 1, 0, STEPS.splice(STEPS.findIndex(q => q.id === 'squad'), 1)[0]);
// the basics: you alone, then the LT (north gate), the squad, the walls and the weapon table. Sergeant Stone and the open map follow.
// the side gates are left out because the horde only comes for them later
const BASICS = STEPS.slice(0, STEPS.findIndex(q => q.id === 'table') + 1).filter(q => !q.route);
const basicsLeft = () => BASICS.filter(q => !g.done.has(q.id)).length;
const basicsDone = () => !basicsLeft();
// ---------- forward outposts: up to three walled bases you place anywhere, wired to the main base ----------
const OB_W = 320, OB_H = 200, OB_MAX = 3;
const fwdCount = () => g.obs.filter(o => !o.home).length;
const fwdOf = key => g.obs.filter(o => !o.home && (o.parent || 'main') === key).length + (key === 'main' ? 0 : (obOf(key) || {}).merged || 0);
const HOME_FWD = 2, MERGE_GAP = 320;
const obCost = () => 250 + 150 * fwdCount();
const obOf = id => g.obs.find(o => o.id === id) || ((g.xl || []).find(c => c.id === id) || {}).base;
// every corridor: a base's first one sits on the base itself (o.link), any more are in g.xl as { id, base, link }
const links = () => [...g.obs.filter(o => o.link), ...(g.xl || [])];
const linkFrom = c => c.base || c;
// groups of bases joined by corridors
let NETC = null;
function netGroups() {
  if (NETC && NETC.g === g && NETC.t === g.time && NETC.n === g.obs.length) return NETC;
  const par = new Map([['main', 'main'], ...g.obs.map(o => [o, o])]), find = n => { while (par.get(n) !== n) { if (!par.has(n)) return n; n = par.get(n); } return n; };
  for (const c of links()) { const a = find(linkFrom(c)), b = find(c.link.to || 'main'); if (a !== b) par.set(a, b); }
  const size = new Map(), of = new Map(); for (const n of par.keys()) { const r = find(n); of.set(n, r); size.set(r, (size.get(r) || 0) + 1); }
  return NETC = { g, t: g.time, n: g.obs.length, of, size, best: Math.max(...size.values()), total: par.size };
}
const netCount = () => { const n = netGroups().best; return n > 1 ? n : 0; };   // how many bases the biggest connected group has, the main base included
const allJoined = () => { const N = netGroups(); return N.best === N.total; };
const OB_LVL = [null, { hp: 1, dmg: 1 }, { hp: 1.7, dmg: 1.25 }, { hp: 2.5, dmg: 1.5 }];
const obUpCost = o => [0, 450, 900][o.lvl];
// every link makes the whole connected network harder to break into: +25% walls and gates per link, up to double
const netMul = () => 1 + 0.25 * Math.min(4, links().length);
const BRACE_MAX = 3, braceCost = id => 15 * (1 + ((g.brace || {})[id] || 0));   // the LT and Stone reinforce walls: +20% each time, three times
const wallMax = id => { const q = SEC[id], o = q && q.ob && obOf(q.ob); return Math.round((q && q.cp ? 1.5 : 1) * (1 + 0.2 * ((g.brace || {})[id] || 0)) * (1 + 0.25 * perk('walls')) * WALL_HP[g.wallLvl] * (o ? OB_LVL[o.lvl].hp * (o.home ? 1.6 : 1) : 1) * (!o || inNet(o) ? netMul() : 1)); };
function refreshNet() {
  for (const id of g.walls) { const w = g.wallHp[id]; if (!w) continue; const m = wallMax(id); w.hp = w.hp * m / w.max; w.max = m; }
  const k = netMul();
  for (const gid in g.gates) { const gt = g.gates[gid], G = GATES[gid]; if (!gt.max) continue; const o = G && G.ob && obOf(G.ob), on = !o || inNet(o); const nk = on ? k : 1, m = gt.max / (gt.km || 1) * nk; gt.hp = gt.hp * m / gt.max; gt.max = m; gt.km = nk; }
}
const obGate = o => { const el = g.electric || o.lvl >= 2, hp = Math.round((el ? 650 : 300) * OB_LVL[o.lvl].hp); return { hp, max: hp, electric: el, cd: 0, hitT: 0, pop: 0 }; };
// a grown outpost keeps its old footprint inside the new one, shifting to whichever side has room
function obFits(b, self) {
  if (b.x0 < MX0 + 60 || b.y0 < MY0 + 60 || b.x1 > MX1 - 60 || b.y1 > MY1 - 60) return false;
  if (b.x1 > C.x0 - 110 && b.x0 < C.x1 + 110 && b.y1 > C.y0 - 110 && b.y0 < EXP_Y1 + 60) return false;
  if (links().some(c => linkFrom(c) !== self && c.link.to !== self && c.link.rects.some(r => rectsOverlap(b, r, 40)))) return false;
  if (nestNear(b, 140)) return false;
  return !g.obs.some(o => o !== self && b.x1 > o.x0 - 60 && b.x0 < o.x1 + 60 && b.y1 > o.y0 - 60 && b.y0 < o.y1 + 60);
}
function dropLink(c) {
  for (let i = SECTIONS.length - 1; i >= 0; i--) if (SECTIONS[i].ob === c.id && SECTIONS[i].link) { const id = SECTIONS[i].id; delete SEC[id]; g.walls.delete(id); delete g.wallHp[id]; g.wallLost.delete(id); if (g.brace) delete g.brace[id]; SECTIONS.splice(i, 1); }
  if (c.base) g.xl = g.xl.filter(q => q !== c); else c.link = null; NETC = null; NAV.kt = -1;
}
// build a corridor for base o: its first one, or an extra one
function joinBase(o, pl) {
  let c = o; if (o.link) { g.xl = g.xl || []; g.xlN = (g.xlN || 0) + 1; c = { id: 'x' + g.xlN, base: o, link: null }; g.xl.push(c); }
  buildLink(c, pl); for (const w of SECTIONS) if (w.ob === c.id && w.link && !g.walls.has(w.id)) raiseWall(w.id); NETC = null; return c;
}
// a base's walls moved: every corridor that touches it is laid again to the new gates
function rejoin(o) {
  const L = links().filter(c => linkFrom(c) === o || c.link.to === o), redo = L.map(c => ({ from: linkFrom(c), to: c.link.to || null, k: c.link.k, m: c.link.m })), seen = new Set();
  for (const c of L) dropLink(c);
  for (const r of redo) {
    const key = [r.from.id, r.to ? r.to.id : 'main'].sort().join(); if (r.from === r.to || seen.has(key) || !g.obs.includes(r.from) || (r.to && !g.obs.includes(r.to))) continue; seen.add(key);
    const all = linkRoutes(r.from), same = all.filter(q => (q.to || null) === r.to).sort((a, b) => (a.k === r.k ? 0 : 1) + (a.m === r.m ? 0 : 1) - (b.k === r.k ? 0 : 1) - (b.m === r.m ? 0 : 1) || a.len - b.len), pl = same[0] || all[0];
    if (pl) joinBase(r.from, pl);
  }
}
function obClear(o) {
  for (let i = SECTIONS.length - 1; i >= 0; i--) if (SECTIONS[i].ob === o.id) { const id = SECTIONS[i].id; delete SEC[id]; g.walls.delete(id); delete g.wallHp[id]; delete g.wallPop[id]; g.wallLost.delete(id); SECTIONS.splice(i, 1); }
  for (const k of 'NSWE') { delete GATES[o.id + k]; delete g.gates[o.id + k]; }
}
function growOutpost(o, w, h) {
  const ow = o.x1 - o.x0, oh = o.y1 - o.y0; if (w <= ow && h <= oh) return false;
  const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2, dx = (w - ow) / 2, dy = (h - oh) / 2;
  let nb = null;
  for (const [sx, sy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const b = obBox(cx + sx * dx, cy + sy * dy, w, h); if (obFits(b, o)) { nb = b; break; } }
  if (!nb) return false;
  const old = { x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1 };
  obClear(o); Object.assign(o, nb); obGeometry(o); rejoin(o);
  // its own guns and pads spread out with the walls
  const remap = q => { q.x = Math.round(o.x0 + (q.x - old.x0) * (o.x1 - o.x0) / (old.x1 - old.x0)); q.y = Math.round(o.y0 + (q.y - old.y0) * (o.y1 - o.y0) / (old.y1 - old.y0)); };
  for (const st of g.structs) if (st.kind === 'tower' && st.ob === o.id && !st.carried) remap(st);
  for (const q of o.pads) remap(q);
  const ncx = (o.x0 + o.x1) / 2, ncy = (o.y0 + o.y1) / 2;
  o.end = [clamp(o.anchor[0], o.x0 + 30, o.x1 - 30), clamp(o.anchor[1], o.y0, o.y1)];
  for (const sd of g.soldiers) if (sd.home.ob === o) { sd.home.x = ncx; sd.home.y = ncy; }
  // towers and posts caught inside, or under the new walls, end up inside; towers join this outpost
  for (const st of g.structs) {
    if (st.carried || !(st.x > o.x0 - 50 && st.x < o.x1 + 50 && st.y > o.y0 - 50 && st.y < o.y1 + 50)) continue;
    if (st.kind === 'tower') st.ob = o.id;
    st.x = clamp(st.x, o.x0 + 55, o.x1 - 55); st.y = clamp(st.y, o.y0 + 70, o.y1 - 40);
  }
  for (let i = 0; i < 24; i++) g.fx.push({ k: 'dust', x: rand(o.x0, o.x1), y: rand(o.y0, o.y1), t: 0, life: 0.9 });
  g.shake = Math.max(g.shake, 0.3); clearScenery(o);
  return true;
}
function obFreeSpot(o) {
  for (let y = o.y0 + 75; y <= o.y1 - 70; y += 15) for (let x = o.x0 + 70; x <= o.x1 - 70; x += 15) {
    if (g.structs.some(st => Math.hypot(st.x - x, st.y - y) < 80) || o.pads.some(q => !g.done.has(q.id) && Math.hypot(q.x - x, q.y - y) < 80) || Math.hypot(x - (o.x0 + o.x1) / 2, y - (o.y0 + o.y1) / 2 - 8) < 70) continue;
    if ([...'NSWE'].some(k => rectDist(x, y, GATES[o.id + k]) < 60)) continue;
    return [x, y];
  }
  return null;
}
function upgradeOutpost(o) {
  o.lvl++;
  const grew = growOutpost(o, OB_SIZE[o.lvl][0], OB_SIZE[o.lvl][1]);
  const [type, name, cost] = o.lvl === 2 ? ['tesla', 'Tesla Tower', 260] : ['missile', 'Missile Tower', 320];
  const sp = obFreeSpot(o); if (sp) o.pads.push({ id: o.id + 't' + (o.pads.length + 1), kind: 'tower', type, x: sp[0], y: sp[1], cost, name, ob: o.id });
  for (const q of SECTIONS) if (q.ob === o.id) { if (g.walls.has(q.id)) { const m = wallMax(q.id); g.wallHp[q.id] = { hp: m, max: m, hitT: 0 }; g.wallPop[q.id] = 0; } else { g.wallLost.delete(q.id); raiseWall(q.id); } }
  for (const k of 'NSWE') g.gates[o.id + k] = obGate(o);
  g.banner = { text: (o.home ? o.n + ' BASE ' : 'FORWARD BASE ' + o.n + ' ') + '★'.repeat(o.lvl) + '!', t: 0, col: '#ffd24a', sub: (grew ? 'BASE GROWS · ' : '') + (o.lvl === 2 ? 'STEEL WALLS · ELECTRIC GATES · GUNS +25% · NEW TESLA SLOT' : 'SPIKED WALLS · GUNS +50% · NEW MISSILE SLOT · +2 SOLDIERS') };
  if (!o.home) tryMerge(o);
}
const obOn = o => inNet(o) || o.posts.every(id => g.structs.some(s => s.sid === id && !s.broken));
const obAt = (x, y) => g.obs.find(o => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1);
const obBox = (x, y, w = OB_W, h = OB_H) => ({ x0: Math.round(x - w / 2), y0: Math.round(y - h / 2), x1: Math.round(x + w / 2), y1: Math.round(y + h / 2) });
const OB_SIZE = [0, [320, 200], [440, 280], [520, 330]];
// is a point inside (or within m of) a forward base or a corridor?
const nearBases = (x, y, m) => g.obs.some(o => x > o.x0 - m && x < o.x1 + m && y > o.y0 - m && y < o.y1 + m) || links().some(c => c.link.rects.some(r => x > r.x0 - m && x < r.x1 + m && y > r.y0 - m && y < r.y1 + m));
const nestNear = (B, m) => g.zombies.some(z => z.type === 'nest' && z.hp > 0 && z.x > B.x0 - m && z.x < B.x1 + m && z.y > B.y0 - m && z.y < B.y1 + m);
const rectDist = (x, y, R) => Math.hypot(x - clamp(x, R.x, R.x + R.w), y - clamp(y, R.y, R.y + R.h));
function obValid(b) {
  if (!boxOpen(b)) return false;
  { const P = heliPad(); if (rectsOverlap(b, { x0: P.x - HELI_PAD_R, x1: P.x + HELI_PAD_R, y0: P.y - HELI_PAD_R, y1: P.y + HELI_PAD_R }, 40)) return false; }
  if (SITES.some(q => !baseOf(q.area) && rectsOverlap(b, obBox(q.x, q.y, BASE_W, BASE_H), 60))) return false;
  if (b.x0 < MX0 + 60 || b.y0 < MY0 + 60 || b.x1 > MX1 - 60 || b.y1 > MY1 - 60) return false;
  if (b.x1 > C.x0 - 110 && b.x0 < C.x1 + 110 && b.y1 > C.y0 - 110 && b.y0 < EXP_Y1 + 60) return false;
  const M = mergeTarget(b);
  for (const o of g.obs) if (o !== (M && M.H) && b.x1 > o.x0 - 60 && b.x0 < o.x1 + 60 && b.y1 > o.y0 - 60 && b.y0 < o.y1 + 60) return false;
  if (links().some(c => c.link.rects.some(r => rectsOverlap(b, r, 40)))) return false;
  const inB = (x, y, k) => x > b.x0 - k && x < b.x1 + k && y > b.y0 - k && y < b.y1 + k;
  if (g.structs.some(s => !s.carried && inB(s.x, s.y, 40) && !(M && s.ob === M.H.id))) return false;
  if (g.zombies.some(z => z.hp > 0 && inB(z.x, z.y, z.type === 'nest' ? 120 : 10))) return false;
  return true;
}
// ---------- merging: a forward base set down close to a home base joins it as one bigger walled base ----------
const boxGap = (a, b) => Math.max(0, a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);
function mergeTarget(b, self) {
  let best = null;
  for (const H of g.obs) {
    if (!H.home || H === self) continue;
    const gap = boxGap(b, H); if (gap > MERGE_GAP) continue;
    const U = { x0: Math.min(b.x0, H.x0), y0: Math.min(b.y0, H.y0), x1: Math.max(b.x1, H.x1), y1: Math.max(b.y1, H.y1) };
    if (U.x1 - U.x0 > 1500 || U.y1 - U.y0 > 1200) continue;
    if (U.x0 < MX0 + 60 || U.y0 < MY0 + 60 || U.x1 > MX1 - 60 || U.y1 > MY1 - 60) continue;
    if (U.x1 > C.x0 - 110 && U.x0 < C.x1 + 110 && U.y1 > C.y0 - 110 && U.y0 < EXP_Y1 + 60) continue;
    if (g.obs.some(o => o !== H && o !== self && rectsOverlap(U, o, 40))) continue;
    if (nestNear(U, 100)) continue;
    if (!best || gap < best.gap) best = { H, U, gap };
  }
  return best;
}
function tryMerge(F) {
  if (!F || F.home) return false;
  const M = mergeTarget(F, F); if (!M) return false;
  const { H, U } = M;
  // the forward base's walls come down; the home base's walls go up around both
  for (const c of links()) { if (c.link.to === F) c.link.to = H; if (c.base === F) c.base = H; }
  if (F.link) { g.xl = g.xl || []; g.xlN = (g.xlN || 0) + 1; g.xl.push({ id: 'x' + g.xlN, base: H, link: F.link }); F.link = null; }
  NETC = null;
  obClear(F); g.obs.splice(g.obs.indexOf(F), 1);
  obClear(H); Object.assign(H, U); obGeometry(H);
  for (const q of SECTIONS) if (q.ob === H.id) raiseWall(q.id);
  for (const kk of 'NSWE') g.gates[H.id + kk] = obGate(H);
  rejoin(H);
  // its guns, posts, pads and soldiers join the home base
  for (const st of g.structs) if (st.ob === F.id) st.ob = H.id;
  for (const q of F.pads) if (!g.done.has(q.id)) { q.ob = H.id; H.pads.push(q); }
  if (F.parent === H.id) H.merged = (H.merged || 0) + 1;
  H.extraSq = (H.extraSq || 0) + (F.squad ? 4 : 0) + 2;
  const cx = (H.x0 + H.x1) / 2, cy = (H.y0 + H.y1) / 2;
  for (const sd of g.soldiers) if (sd.home.ob === H) sd.home = { x: cx, y: cy, ob: H };
  for (const sd of g.soldiers) if (sd.home.ob === F) {
    // the forward squad moves in, taking free posts in the bigger base
    let k = 0; while (g.soldiers.some(o => o.home.ob === H && o.k === k)) k++;
    sd.home = { x: cx, y: cy, ob: H }; sd.k = k;
  }
  g.soldiers = g.soldiers.filter(sd => sd.home.ob !== H || sd.k < squadSize(H));
  // anything caught under the new walls ends up inside
  for (const st of g.structs) {
    if (st.carried || !(st.x > H.x0 - 50 && st.x < H.x1 + 50 && st.y > H.y0 - 50 && st.y < H.y1 + 50)) continue;
    if (st.kind === 'tower') st.ob = H.id;
    st.x = clamp(st.x, H.x0 + 55, H.x1 - 55); st.y = clamp(st.y, H.y0 + 70, H.y1 - 40);
  }
  for (const sp of g.structs) if (sp.kind === 'bhq' && sp.ob === H.id) { const nx = clamp(sp.x, H.x0 + 120, H.x1 - 120), ny = clamp(sp.y, H.y0 + 130, H.y1 - 80); sp.x = nx; sp.y = ny; }
  // two more gun pads in the new ground
  const sp1 = obFreeSpot(H); if (sp1) H.pads.push({ id: H.id + 'm' + (H.merged || 0) + 'a' + g.wave, kind: 'tower', type: 'missile', x: sp1[0], y: sp1[1], cost: 320, name: 'Missile Tower', ob: H.id });
  const sp2 = obFreeSpot(H); if (sp2) H.pads.push({ id: H.id + 'm' + (H.merged || 0) + 'b' + g.wave, kind: 'tower', type: 'tesla', x: sp2[0], y: sp2[1], cost: 300, name: 'Tesla Tower', ob: H.id });
  for (let i = 0; i < 40; i++) g.fx.push({ k: 'dust', x: rand(H.x0, H.x1), y: rand(H.y0, H.y1), t: 0, life: 0.9 });
  clearScenery(H);
  g.banner = { text: 'BASES MERGED!', t: 0, col: '#7dff6a', sub: H.n + ' BASE GROWS · +2 SOLDIERS · NEW GUN PADS' };
  g.shake = Math.max(g.shake, 0.4); sfx('build'); buzz(60);
  return true;
}
function obGeometry(o) {
  const { x0, y0, x1, y1 } = o, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, t = 30, gw = 60;
  const S = (k, side, x, y, w, h) => ({ id: o.id + k, side, x, y, w, h, fwd: true, ob: o.id, box: o });
  const secs = [
    S('T1', 'top', x0, y0, cx - gw / 2 - x0, t), S('T2', 'top', cx + gw / 2, y0, x1 - cx - gw / 2, t),
    S('B1', 'bottom', x0, y1 - t, cx - gw / 2 - x0, t), S('B2', 'bottom', cx + gw / 2, y1 - t, x1 - cx - gw / 2, t),
    S('L1', 'left', x0, y0 + t, t, cy - gw / 2 - y0 - t), S('L2', 'left', x0, cy + gw / 2, t, y1 - t - cy - gw / 2),
    S('R1', 'right', x1 - t, y0 + t, t, cy - gw / 2 - y0 - t), S('R2', 'right', x1 - t, cy + gw / 2, t, y1 - t - cy - gw / 2),
  ];
  for (const q of secs) { SECTIONS.push(q); SEC[q.id] = q; placeSection(q); }
  const G = (k, x, y, w, h, horiz, out, inn) => { GATES[o.id + k] = { id: o.id + k, fwd: true, ob: o.id, x, y, w, h, horiz, out, inn, pad: inn }; };
  G('N', cx - gw / 2, y0, gw, t, true, [cx, y0 - 34], [cx, y0 + 60]);
  G('S', cx - gw / 2, y1 - t, gw, t, true, [cx, y1 + 34], [cx, y1 - 60]);
  G('W', x0, cy - gw / 2, t, gw, false, [x0 - 34, cy], [x0 + 60, cy]);
  G('E', x1 - t, cy - gw / 2, t, gw, false, [x1 + 34, cy], [x1 - 60, cy]);
}
function placeOutpost(x, y, parent = 'main') {
  let n = 1; while (g.obs.some(o => !o.home && o.n === n)) n++;
  const o = Object.assign(obBox(x, y), { id: 'o' + n, n, parent, lvl: 1, posts: [], postPads: [], squad: false, on: false });
  g.obs.push(o); obGeometry(o);
  for (const q of SECTIONS) if (q.ob === o.id) raiseWall(q.id);
  for (const k of 'NSWE') g.gates[o.id + k] = obGate(o);
  // the supply line: a post every ~260px between the main base and the outpost, nudged off the roads
  const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
  const PB = obOf(parent) || C, ax = clamp(cx, PB.x0 + 30, PB.x1 - 30), ay = clamp(cy, PB.y0, PB.y1), bx = clamp(ax, o.x0 + 30, o.x1 - 30), by = clamp(ay, o.y0, o.y1);
  o.anchor = [ax, ay]; o.end = [bx, by];
  const d = Math.hypot(bx - ax, by - ay), np = Math.max(0, Math.ceil(d / 260) - 1), ux = -(by - ay) / (d || 1), uy = (bx - ax) / (d || 1);
  for (let i = 1; i <= np; i++) {
    const f = i / (np + 1), mx = ax + (bx - ax) * f, my = ay + (by - ay) * f;
    let px = mx, py = my;
    for (const off of [0, 70, -70, 140, -140]) { const tx = mx + ux * off, ty = my + uy * off; if (tx > MX0 + 60 && tx < MX1 - 60 && ty > MY0 + 100 && ty < MY1 - 60 && distToPath(tx, ty, true) > 60) { px = tx; py = ty; break; } }
    const q = { id: o.id + 'p' + i, kind: 'post', ob: o.id, x: Math.round(px), y: Math.round(py), cost: 80, name: 'Supply Post' };
    o.postPads.push(q); o.posts.push(q.id);
  }
  o.pads = [
    { id: o.id + 't1', kind: 'tower', type: 'mg', x: o.x0 + 75, y: o.y0 + 80, cost: 160, name: 'Machine Gun', ob: o.id },
    { id: o.id + 't2', kind: 'tower', type: 'cannon', x: o.x1 - 75, y: o.y0 + 80, cost: 200, name: 'Cannon', ob: o.id },
    { id: o.id + 'sq', kind: 'fsquad', x: o.x0 + 75, y: o.y1 - 52, cost: 200, name: 'Forward Squad', ob: o.id },
    { id: o.id + 't3', kind: 'tower', type: 'mg', x: o.x1 - 75, y: o.y1 - 52, cost: 220, name: 'Machine Gun', ob: o.id },
  ];
  clearScenery(o);
  g.banner = { text: 'FORWARD BASE ' + n + '!', t: 0, col: '#7dff6a', sub: np ? 'BUILD ' + np + ' SUPPLY POST' + (np > 1 ? 'S' : '') + ' TO POWER IT' : 'POWERED BY THE MAIN BASE' };
  for (let i = 0; i < 16; i++) g.fx.push({ k: 'dust', x: rand(o.x0, o.x1), y: rand(o.y0, o.y1), t: 0, life: 0.9 });
  sfx('build'); buzz(40); g.shake = Math.max(g.shake, 0.25);
  return o;
}
// ---------- links: a walled corridor from a main-base gate to a forward base, so soldiers can move between them ----------
const LINK_D = 65, LINK_T = 30;
const rectsOverlap = (a, b, m) => a.x1 > b.x0 - m && a.x0 < b.x1 + m && a.y1 > b.y0 - m && a.y0 < b.y1 + m;
const linkCost = pl => Math.round((250 + pl.len * 0.3) / 10) * 10;
function cleanPath(P) {
  const out = [P[0]];
  for (let i = 1; i < P.length; i++) { const a = out[out.length - 1]; if (Math.hypot(P[i][0] - a[0], P[i][1] - a[1]) >= 1) out.push(P[i]); }
  for (let i = 1; i < out.length - 1;) {
    const a = out[i - 1], b = out[i], c = out[i + 1], d1 = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], d2 = [Math.sign(c[0] - b[0]), Math.sign(c[1] - b[1])];
    if (d1[0] === d2[0] && d1[1] === d2[1]) out.splice(i, 1); else if (d1[0] === -d2[0] && d1[1] === -d2[1]) return null; else i++;
  }
  for (let i = 1; i < out.length; i++) if (out[i][0] !== out[i - 1][0] && out[i][1] !== out[i - 1][1]) return null;
  return out;
}
const legRect = (a, b, d) => ({ x0: Math.min(a[0], b[0]) - d, x1: Math.max(a[0], b[0]) + d, y0: Math.min(a[1], b[1]) - d, y1: Math.max(a[1], b[1]) + d });
function linkOk(P, o, tgt) {
  const MB = { x0: C.x0, x1: C.x1, y0: C.y0, y1: EXP_Y1 };
  for (let i = 0; i < P.length - 1; i++) {
    const R = legRect(P[i], P[i + 1], LINK_D);
    if (R.x0 < MX0 + 40 || R.y0 < MY0 + 40 || R.x1 > MX1 - 40 || R.y1 > MY1 - 40) return false;
    if (nestNear(R, 120)) return false;
    if ((i > 0 || tgt) && rectsOverlap(R, MB, -2)) return false;
    if (i < P.length - 2 && rectsOverlap(R, o, -2)) return false;
    for (const q of g.obs) { if (q === o) continue; if (q === tgt ? i > 0 && rectsOverlap(R, q, -2) : rectsOverlap(R, q, 10)) return false; }
    if (links().some(c => c.link.rects.some(r => rectsOverlap(R, r, 10)))) return false;
  }
  return true;
}
function planLinks(o, raw) {
  const best = {}, all = {};
  const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
  const tg = [['N', 0, -1, null], ['W', -1, 0, null], ['E', 1, 0, null]];
  for (const q of g.obs) if (q !== o) for (const [kk, x, y] of [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]]) tg.push([q.id + kk, x, y, q]);
  for (const [m, mx, my, to] of tg) for (const [k, kx, ky] of [['N', 0, -1], ['S', 0, 1], ['W', -1, 0], ['E', 1, 0]]) {
    if (linkOpen(m) || linkOpen(o.id + k)) continue;
    const G = GATES[m]; if (!G) continue;
    const S = my < 0 ? [G.x + G.w / 2, G.y] : my > 0 ? [G.x + G.w / 2, G.y + G.h] : mx < 0 ? [G.x, G.y + G.h / 2] : [G.x + G.w, G.y + G.h / 2];
    const E = k === 'N' ? [cx, o.y0] : k === 'S' ? [cx, o.y1] : k === 'W' ? [o.x0, cy] : [o.x1, cy];
    const S1 = [S[0] + mx * 80, S[1] + my * 80], E1 = [E[0] + kx * 80, E[1] + ky * 80];
    for (const K of [[E1[0], S1[1]], [S1[0], E1[1]]]) {
      const P = cleanPath([S, S1, K, E1, E]); if (!P || !linkOk(P, o, to)) continue;
      let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
      (all[k] = all[k] || []).push({ pts: P, len, m, k, to });
    }
  }
  if (raw) return all;
  for (const k in all) { const L = all[k].sort((a, b) => a.len - b.len), i = ((o.route && o.route[k]) || 0) % L.length; best[k] = Object.assign({ i, n: L.length }, L[i]); }
  return best;
}
// the route finder: goes round bases, corridors, nests and empty base sites with as many corners as it takes.
// It searches a grid made of the lines that just clear every obstacle, once for each free side of the base
function findRoutes(o, want, noNest) {
  const D = LINK_D + 11, ob = [], add = (b, m = D) => ob.push([b.x0 - m, b.y0 - m, b.x1 + m, b.y1 + m]);
  add({ x0: C.x0, x1: C.x1, y0: C.y0, y1: EXP_Y1 }); for (const q of g.obs) add(q); for (const c of links()) for (const r of c.link.rects) add(r);
  if (!noNest) for (const z of g.zombies) if (z.type === 'nest' && z.hp > 0) add({ x0: z.x, x1: z.x, y0: z.y, y1: z.y }, LINK_D + 122);
  for (const q of SITES) if (!baseOf(q.area)) add(obBox(q.x, q.y, BASE_W, BASE_H));
  const bx0 = MX0 + 41 + LINK_D, bx1 = MX1 - 41 - LINK_D, by0 = MY0 + 41 + LINK_D, by1 = MY1 - 41 - LINK_D, DIR = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
  const end = (id, k) => { const G = GATES[id]; if (!G || linkOpen(id)) return null; const [dx, dy] = DIR[k], p = [dx > 0 ? G.x + G.w : dx < 0 ? G.x : G.x + G.w / 2, dy > 0 ? G.y + G.h : dy < 0 ? G.y : G.y + G.h / 2], q = [p[0] + dx * 80, p[1] + dy * 80]; return q[0] < bx0 || q[0] > bx1 || q[1] < by0 || q[1] > by1 || ob.some(b => q[0] > b[0] && q[0] < b[2] && q[1] > b[1] && q[1] < b[3]) ? null : { id, k, p, q, dx, dy }; };
  const from = [...'NSWE'].map(k => end(o.id + k, k)).filter(Boolean), to = [];
  if (want(null)) for (const k of 'NWE') { const e = end(k, k); if (e) to.push(Object.assign(e, { to: null })); }
  for (const q of g.obs) if (q !== o && want(q)) for (const k of 'NSWE') { const e = end(q.id + k, k); if (e) to.push(Object.assign(e, { to: q })); }
  if (!from.length || !to.length) return [];
  const uniq = (a, lo, hi) => [...new Set(a.filter(v => v >= lo && v <= hi))].sort((x, y) => x - y);
  const xs = uniq([bx0, bx1, ...ob.flatMap(b => [b[0], b[2]]), ...[...from, ...to].map(e => e.q[0])], bx0, bx1), ys = uniq([by0, by1, ...ob.flatMap(b => [b[1], b[3]]), ...[...from, ...to].map(e => e.q[1])], by0, by1);
  const W_ = xs.length, H_ = ys.length, ix = new Map(xs.map((v, i) => [v, i])), iy = new Map(ys.map((v, i) => [v, i])), HB = new Uint8Array(W_ * H_), VB = new Uint8Array(W_ * H_);
  for (const [x0, y0, x1, y1] of ob) for (let j = 0; j < H_; j++) for (let i = 0; i < W_; i++) {
    if (ys[j] > y0 && ys[j] < y1 && i < W_ - 1 && xs[i] < x1 && xs[i + 1] > x0) HB[j * W_ + i] = 1;
    if (xs[i] > x0 && xs[i] < x1 && j < H_ - 1 && ys[j] < y1 && ys[j + 1] > y0) VB[j * W_ + i] = 1;
  }
  const V = [[0, -1], [1, 0], [0, 1], [-1, 0]], dOf = (dx, dy) => V.findIndex(v => v[0] === dx && v[1] === dy), TURN = 170, out = [];
  for (const f of from) {
    const n = W_ * H_ * 4, G = new Float64Array(n).fill(1e9), pr = new Int32Array(n).fill(-1), heap = [];
    const push = (v, st) => { heap.push([v, st]); let k = heap.length - 1; while (k) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; const t = heap[q]; heap[q] = heap[k]; heap[k] = t; k = q; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let m = k; const l = 2 * k + 1; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1; if (m === k) break; const t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m; } } return top; };
    const s0 = (iy.get(f.q[1]) * W_ + ix.get(f.q[0])) * 4 + dOf(f.dx, f.dy); G[s0] = 0; push(0, s0);
    while (heap.length) {
      const [v, st] = pop(); if (v > G[st]) continue; const d = st & 3, c = st >> 2, i = c % W_, j = (c / W_) | 0;
      for (let e = 0; e < 4; e++) {
        if (e === ((d + 2) & 3)) continue; const a = i + V[e][0], b = j + V[e][1]; if (a < 0 || b < 0 || a >= W_ || b >= H_) continue;
        if (e === 1 ? HB[c] : e === 3 ? HB[c - 1] : e === 2 ? VB[c] : VB[c - W_]) continue;
        const nv = v + Math.abs(xs[a] - xs[i]) + Math.abs(ys[b] - ys[j]) + (e === d ? 0 : TURN), ns = (b * W_ + a) * 4 + e; if (nv < G[ns]) { G[ns] = nv; pr[ns] = st; push(nv, ns); }
      }
    }
    for (const t of to) {
      const c = iy.get(t.q[1]) * W_ + ix.get(t.q[0]), inn = dOf(-t.dx, -t.dy); let bs = -1, bv = 1e9;
      for (let d = 0; d < 4; d++) { if (d === ((inn + 2) & 3)) continue; const v = G[c * 4 + d] + (d === inn ? 0 : TURN); if (v < bv) { bv = v; bs = c * 4 + d; } }
      if (bs < 0) continue;
      const P = [t.p]; for (let st = bs; st >= 0; st = pr[st]) { const q = st >> 2; P.push([xs[q % W_], ys[(q / W_) | 0]]); } P.push(f.p);
      const L = cleanPath(P); if (!L || !uTurnOk(L)) continue;
      let len = 0; for (let i = 1; i < L.length; i++) len += Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]);
      if (noNest || linkOk(L, o, t.to)) out.push({ pts: L, len, m: t.id, k: f.k, to: t.to });
    }
  }
  return out;
}
// a tight U-turn would fold a corridor's own walls over each other
function uTurnOk(P) {
  for (let i = 1; i < P.length - 2; i++) { const a = P[i - 1], b = P[i], c = P[i + 1], d = P[i + 2], t1 = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), t2 = (c[0] - b[0]) * (d[1] - c[1]) - (c[1] - b[1]) * (d[0] - c[0]); if (t1 * t2 > 0 && Math.hypot(c[0] - b[0], c[1] - b[1]) < 2 * LINK_D + 14) return false; }
  return true;
}
// every way base o can reach a base it isn't connected to yet
function linkRoutes(o) {
  NETC = null; const N = netGroups(), mine = N.of.get(o), other = q => N.of.get(q || 'main') !== mine;
  const L = Object.values(planLinks(o, true)).flat().filter(q => other(q.to) && uTurnOk(q.pts)), have = new Set(L.map(q => q.k + q.m));
  for (const r of findRoutes(o, other)) if (!have.has(r.k + r.m)) L.push(r);
  return L.sort((a, b) => a.len - b.len);
}
const planLink = (o, k, m) => { if (m) { const L = Object.values(planLinks(o, true)).flat().filter(p => p.m === m && (!k || p.k === k)).sort((a, b) => a.len - b.len); return L[0] || null; } const all = planLinks(o); if (k) return all[k] || null; return Object.values(all).sort((a, b) => a.len - b.len)[0] || null; };
const gateName = m => GATES[m] && GATES[m].ob ? 'Base ' + obOf(GATES[m].ob).n + ' ' + SIDE_NAME[m.slice(-1)] : SIDE_NAME[m] + ' gate';
const SIDE_NAME = { N: 'North', S: 'South', W: 'West', E: 'East' };
function linkPadPos(o, k) { const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2; return k === 'N' ? [cx, o.y0 + 64] : k === 'S' ? [cx, o.y1 - 70] : k === 'W' ? [o.x0 + 66, cy] : [o.x1 - 66, cy]; }
function buildLink(o, plan) {
  const P = plan.pts, d = LINK_D, t = LINK_T, dir = i => [Math.sign(P[i + 1][0] - P[i][0]), Math.sign(P[i + 1][1] - P[i][1])];
  let n = 0;
  for (const sg of [1, -1]) {
    // each side wall follows the centre line, offset by d; at a corner the two offsets meet exactly
    const off = P.map((p, i) => { let ox = 0, oy = 0; for (const v of [i > 0 ? dir(i - 1) : null, i < P.length - 1 ? dir(i) : null]) if (v) { ox += -v[1] * sg * d; oy += v[0] * sg * d; } return [p[0] + ox, p[1] + oy]; });
    for (let i = 0; i < off.length - 1; i++) {
      const A = off[i], B = off[i + 1], horiz = A[1] === B[1], len = Math.abs(horiz ? B[0] - A[0] : B[1] - A[1]), pieces = Math.max(1, Math.round(len / 140)), sx = Math.sign(B[0] - A[0]), sy = Math.sign(B[1] - A[1]);
      for (let k = 0; k < pieces; k++) {
        const a = [A[0] + sx * len * k / pieces, A[1] + sy * len * k / pieces], b = [A[0] + sx * len * (k + 1) / pieces, A[1] + sy * len * (k + 1) / pieces];
        const q = { id: o.id + 'K' + (n++), side: horiz ? 'top' : 'left', x: Math.min(a[0], b[0]) - t / 2, y: Math.min(a[1], b[1]) - t / 2, w: Math.abs(b[0] - a[0]) + t, h: Math.abs(b[1] - a[1]) + t, fwd: true, ob: o.id, link: true, box: linkFrom(o) };
        SECTIONS.push(q); SEC[q.id] = q; placeSection(q);
      }
    }
  }
  const lp = [GATES[plan.m].inn, ...P, GATES[linkFrom(o).id + plan.k].inn];
  let len = 0; for (let i = 1; i < lp.length; i++) len += Math.hypot(lp[i][0] - lp[i - 1][0], lp[i][1] - lp[i - 1][1]);
  o.link = { pts: P, m: plan.m, k: plan.k, to: plan.to || null, lp, len, rects: P.slice(1).map((b, i) => legRect(P[i], b, d)) };
  // towers and posts under the new walls move into the corridor
  for (const st of g.structs) if (!st.carried && SECTIONS.some(q => q.ob === o.id && q.link && rectDist(st.x, st.y, q) < 40)) { const [lt] = linkParam(o, st.x, st.y), [lx, ly] = linkPoint(o, lt); st.x = Math.round(lx); st.y = Math.round(ly); }
  // trenches and wire the walls would cut through move outside them
  for (const f of [...(g.trenches || []), ...(g.wires || [])]) {
    const [t0, dd] = linkParam(o, f.x, f.y); let best = null, first = null;
    for (const s of [0, 110, -110, 220, -220]) {
      const t = clamp(t0 + s, 0, o.link.len), p = linkPoint(o, t), q = linkPoint(o, Math.min(o.link.len, t + 20)), r = linkPoint(o, Math.max(0, t - 20)), L = Math.hypot(q[0] - r[0], q[1] - r[1]) || 1, nx = -(q[1] - r[1]) / L, ny = (q[0] - r[0]) / L;
      const need = LINK_D + 44 + Math.abs(Math.cos(f.a || 0) * nx + Math.sin(f.a || 0) * ny) * 100; if (!s && dd >= need) { first = null; break; }
      let sd = (f.x - p[0]) * nx + (f.y - p[1]) * ny; const far = k => Math.hypot(p[0] + nx * 50 * k - HQ.x, p[1] + ny * 50 * k - HQ.y); if (Math.abs(sd) < 4) sd = far(1) > far(-1) ? 1 : -1;
      for (const k of [Math.sign(sd), -Math.sign(sd)]) { const x = Math.round(p[0] + nx * k * need), y = Math.round(p[1] + ny * k * need); first = first || [x, y]; if (!best && !zoneAt(x, y) && !fortNodes().some(n => n.o !== f && Math.hypot(n.x - x, n.y - y) < 120)) best = [x, y]; }
      if (best) break;
    }
    if (!first) continue; const [x, y] = best || first, mx = x - f.x, my = y - f.y; f.x = x; f.y = y; for (const m of f.men || []) { m.x += mx; m.y += my; }
  }
  linkDoors();
}
function sideOf(o, x, y) { const [t] = linkParam(o, x, y), a = linkPoint(o, t); return [x - a[0], y - a[1]]; }
// ---------- checkpoints: where a road runs through a corridor, both walls get a military checkpoint right on the road ----------
function cutChecks(o) {
  let made = 0;
  for (const e of EDGES) {
    if (!edgeOn(e)) continue;
    for (let i = 0; i < e.pts.length - 1; i++) {
      const [ax, ay] = e.pts[i], [bx, by] = e.pts[i + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); if (L < 1) continue;
      for (const q of SECTIONS.filter(q => q.ob === o.id && q.link && !q.cp)) {
        if (!SECTIONS.includes(q)) continue;
        const hz = q.w >= q.h, line = hz ? q.y + q.h / 2 : q.x + q.w / 2, sn = Math.abs(hz ? dy : dx) / L; if (sn < 0.45) continue;   // running alongside, not across
        const f = (line - (hz ? ay : ax)) / (hz ? dy : dx); if (f < 0 || f > 1) continue;
        const c = hz ? ax + dx * f : ay + dy * f, a0 = hz ? q.x : q.y, a1 = a0 + (hz ? q.w : q.h); if (c < a0 || c > a1) continue;
        // all the pieces in this straight run of wall
        const same = SECTIONS.filter(w => w.ob === o.id && w.link && (w.w >= w.h) === hz && Math.abs((hz ? w.y + w.h / 2 : w.x + w.w / 2) - line) < 2), lo = w => hz ? w.x : w.y, hi = w => lo(w) + (hz ? w.w : w.h);
        const run = [q]; for (let grew = true; grew;) { grew = false; for (const w of same) if (!run.includes(w) && run.some(r => lo(w) <= hi(r) + 2 && hi(w) >= lo(r) - 2)) { run.push(w); grew = true; } }
        const A = Math.min(...run.map(lo)), B = Math.max(...run.map(hi)), span = Math.min(clamp(130 / sn, 130, 180), B - A); if (span < 100) continue;
        let c0 = clamp(c - span / 2, A, B - span), c1 = c0 + span; if (c0 - A < 40) c0 = A; if (B - c1 < 40) c1 = B;
        if (run.some(w => w.cp && lo(w) < c1 + 30 && hi(w) > c0 - 30)) continue;   // two roads side by side share one
        let up = 0, hit = 0, nid = Math.max(...SECTIONS.filter(w => w.ob === o.id && w.link).map(w => +w.id.slice(o.id.length + 1) || 0)) + 1;
        const add = (a, b, cp) => { const n = { id: o.id + 'K' + nid++, side: q.side, x: hz ? a : q.x, y: hz ? q.y : a, w: hz ? b - a : q.w, h: hz ? q.h : b - a, fwd: true, ob: o.id, link: true, box: q.box }; if (cp) n.cp = n.door = true; SECTIONS.push(n); SEC[n.id] = n; placeSection(n); return n; };
        for (const w of run) {
          const a = lo(w), b = hi(w); if (b <= c0 + 1 || a >= c1 - 1) continue; hit++;
          const wall = g.walls.has(w.id), hp = g.wallHp[w.id], fr = hp ? hp.hp / hp.max : 1, lost = g.wallLost.has(w.id), br = (g.brace || {})[w.id]; if (wall) up++;
          SECTIONS.splice(SECTIONS.indexOf(w), 1); delete SEC[w.id]; g.walls.delete(w.id); delete g.wallHp[w.id]; g.wallLost.delete(w.id); if (g.brace) delete g.brace[w.id];
          for (const [u, v] of [[a, c0 + 1], [c1 - 1, b]]) if (v - u > 34) { const n = add(u, v); if (br) g.brace[n.id] = br; if (wall) { raiseWall(n.id); g.wallHp[n.id].hp *= fr; g.wallPop[n.id] = 1; } else if (lost) g.wallLost.add(n.id); }
        }
        const n = add(c0, c1, true), mx = n.x + n.w / 2, my = n.y + n.h / 2, v = sideOf(o, mx, my), k = Math.hypot(v[0], v[1]) || 1, out = [v[0] / k, v[1] / k];
        n.o = hz ? [0, Math.sign(out[1]) || 1] : [Math.sign(out[0]) || 1, 0]; if (up) raiseWall(n.id); else if (hit && g.wallLost.size && !g.walls.size) g.wallLost.add(n.id);
        // two riflemen just inside, one at each end
        n.men = [-1, 1].map(j => ({ x: hz ? mx + j * (span / 2 - 14) : mx - n.o[0] * 32, y: hz ? my - n.o[1] * 32 : my + j * (span / 2 - 14) + 8, ang: Math.atan2(n.o[1], n.o[0]), cd: rand(0, 0.5) }));
        NAV.kt = -1; made++;
      }
    }
  }
  return made;
}
function updateChecks(dt) {
  for (const q of SECTIONS) if (q.cp && g.walls.has(q.id)) for (const m of q.men || []) {
    m.cd -= dt; const z = nearestZombie(m, 300 * watchBoost(m));
    if (!z) { const a = Math.atan2(q.o[1], q.o[0]); m.ang = lerpAngle(m.ang, a, dt * 3); continue; }
    m.ang = Math.atan2(z.y - m.y, z.x - m.x); if (m.cd <= 0) { m.cd = 0.5; m.shotT = g.time; shoot(null, m.x + Math.cos(m.ang) * 16, m.y - 18, z, (2.6 + g.wave * 0.6) * (1 + 0.15 * perk('fire')), '#ffe08a'); }
  }
}
function checkItems(items, q, up) {
  const hz = q.w >= q.h, L = hz ? q.w : q.h, cx = q.x + q.w / 2, cy = q.y + q.h / 2, [ox, oy] = q.o || [1, 0], o = q.op || 0;
  const at = (al, out) => hz ? [cx + al, cy + oy * out] : [cx + ox * out, cy + al];
  // on the road: stop line, STOP and a strip of spikes that drops flat when the barrier opens
  items.push({ y: -1e9, d: () => {
    ctx.save(); ctx.translate(cx, cy); if (hz) ctx.rotate(oy > 0 ? Math.PI / 2 : -Math.PI / 2); else if (ox < 0) ctx.rotate(Math.PI);
    ctx.fillStyle = 'rgba(245,240,225,0.75)'; ctx.fillRect(48, -L / 2 + 14, 9, L - 28);
    ctx.save(); ctx.translate(78, 0); ctx.rotate(Math.PI / 2); ctx.scale(1, 1.4); ctx.font = '900 25px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('STOP', 0, 0); ctx.restore();
    ctx.fillStyle = '#2a2d31'; ctx.fillRect(22, -L / 2 + 12, 11, L - 24);
    if (up && o < 0.5) { ctx.fillStyle = '#c9d0d8'; for (let y = -L / 2 + 16; y < L / 2 - 16; y += 11) { ctx.beginPath(); ctx.moveTo(23, y); ctx.lineTo(36, y + 4); ctx.lineTo(23, y + 8); ctx.fill(); } }
    ctx.restore(); ctx.textBaseline = 'alphabetic';
  } });
  if (!up) { secBlocks(q, (x, y, w, d) => items.push({ y: y + d, d: () => drawRubble(x, y, w, d) })); return; }
  const hit = g.wallHp[q.id] && g.wallHp[q.id].hitT > 0 ? Math.sin(g.time * 60) * 2 : 0;
  // sandbags at both ends, on the outside
  for (const e of [-1, 1]) for (let i = 0; i < 3; i++) { const [x, y] = at(e * (L / 2 + 4 + i * 5), 30 + i * 17); items.push({ y: y + 8, d: () => { ctx.strokeStyle = '#4a3a20'; ctx.lineWidth = 1.5; for (const [bx, by] of [[-9, 0], [9, 0], [0, -9]]) { ctx.fillStyle = by ? '#d2b77e' : '#bfa269'; ctx.beginPath(); ctx.ellipse(x + bx, y + by, 12, 6.5, 0, 0, 6.283); ctx.fill(); ctx.stroke(); } } }); }
  // guard booth beside the road
  { const [x, y] = at(-(L / 2 + 38), 46), b = y + 18; items.push({ y: b, d: () => {
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x - 20, b - 4, 48, 10);
    ctx.fillStyle = '#59633f'; ctx.fillRect(x - 21, b - 58, 42, 58); ctx.fillStyle = '#454e31'; ctx.fillRect(x + 9, b - 58, 12, 58);
    ctx.fillStyle = '#17222b'; ctx.fillRect(x - 16, b - 48, 32, 18); ctx.fillStyle = 'rgba(255,214,120,0.75)'; ctx.fillRect(x - 14, b - 46, 28, 14);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#f2efe6' : '#c8322b'; ctx.fillRect(x - 21 + i * 8.4, b - 9, 8.4, 9); }
    ctx.strokeStyle = '#1d2114'; ctx.lineWidth = 2; ctx.strokeRect(x - 21, b - 58, 42, 58);
    ctx.fillStyle = '#6f7a50'; ctx.fillRect(x - 27, b - 70, 54, 14); ctx.strokeRect(x - 27, b - 70, 54, 14);
    ctx.fillStyle = '#f2efe6'; ctx.font = '900 8px system-ui'; ctx.textAlign = 'center'; ctx.fillText('CHECKPOINT', x, b - 60);
  } }); }
  const lamp = o > 0.5 ? '#6dff6a' : '#ff5a3a', post = (x, y, h) => { ctx.fillStyle = '#39424e'; ctx.fillRect(x - 9, y - h, 18, h + 6); ctx.fillStyle = '#ffc02e'; ctx.fillRect(x - 9, y - h + 8, 18, 5); ctx.strokeStyle = '#1c1a18'; ctx.lineWidth = 2; ctx.strokeRect(x - 9, y - h, 18, h + 6); ctx.fillStyle = lamp; ctx.beginPath(); ctx.arc(x, y - h - 4, 5, 0, 6.283); ctx.fill(); };
  // the striped arm swings up from one end
  const arm = (x, y, dx, dy) => { const n = 7; ctx.lineCap = 'butt'; ctx.strokeStyle = '#1c1a18'; ctx.lineWidth = 13; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); ctx.stroke(); for (let i = 0; i < n; i++) { ctx.strokeStyle = i % 2 ? '#f6f2e8' : '#d8332b'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(x + dx * i / n, y + dy * i / n); ctx.lineTo(x + dx * (i + 1) / n, y + dy * (i + 1) / n); ctx.stroke(); } };
  const th = o * 1.4, R = L - 22;
  if (hz) {
    const b = q.y + q.h, x0 = q.x + 9, x1 = q.x + q.w - 9;
    items.push({ y: b + 0.5, d: () => { ctx.save(); ctx.translate(hit, 0);
      const w = (x1 - x0) * (1 - o * 0.9); ctx.fillStyle = 'rgba(60,68,78,0.45)'; ctx.fillRect(x0, b - 40, w, 38); ctx.strokeStyle = '#8d98a4'; ctx.lineWidth = 1.5; ctx.beginPath(); for (let i = 0; i <= w; i += 12) { ctx.moveTo(x0 + i, b - 40); ctx.lineTo(x0 + i, b - 2); } for (const h of [40, 21, 2]) { ctx.moveTo(x0, b - h); ctx.lineTo(x0 + w, b - h); } ctx.stroke();
      post(x0, b, 44); post(x1, b, 34); arm(x0, b - 30, Math.cos(th) * R, -Math.sin(th) * R); ctx.restore(); } });
  } else {
    const y0 = q.y + 10, y1 = q.y + q.h - 8;
    items.push({ y: y0, d: () => { ctx.save(); ctx.translate(hit, 0); post(cx, y0, 44); ctx.restore(); } });
    items.push({ y: y1, d: () => { ctx.save(); ctx.translate(hit, 0);
      const h = (y1 - y0) * (1 - o * 0.9); ctx.fillStyle = '#5d6672'; ctx.fillRect(cx - 5, y0 - 18, 10, h + 10); ctx.strokeStyle = '#1c1a18'; ctx.lineWidth = 2; ctx.strokeRect(cx - 5, y0 - 18, 10, h + 10);
      arm(cx, y0 - 30, 0, Math.cos(th) * R - Math.sin(th) * R * 0.8); post(cx, y1, 34); ctx.restore(); } });
  }
  for (const m of q.men || []) items.push({ y: m.y, d: () => drawChar('soldier4', m.x, m.y, 44, 0, m.ang, false, { u: m }) });
}
// older saves gave corridor walls the same ids as the base's own left wall (L1, L2): give them their own
function fixLinkIds() {
  const old = SECTIONS.filter(q => q.link && /L\d+$/.test(q.id)); if (!old.length) return;
  for (const q of old) {
    const was = q.id, up = g.walls.has(was), hp = g.wallHp[was]; q.id = was.replace(/L(\d+)$/, 'K$1'); SEC[q.id] = q;
    if (up) { g.walls.add(q.id); g.wallHp[q.id] = Object.assign({}, hp); g.wallPop[q.id] = 1; } else if (g.wallLost.has(was)) g.wallLost.add(q.id);
    if (g.brace && g.brace[was]) g.brace[q.id] = g.brace[was];
  }
  for (const q of old) { const was = q.id.replace(/K(\d+)$/, 'L$1'), base = SECTIONS.find(w => w.id === was); if (base) SEC[was] = base; else { delete SEC[was]; g.walls.delete(was); delete g.wallHp[was]; g.wallLost.delete(was); if (g.brace) delete g.brace[was]; } }
}
function linkDoors() {
  fixLinkIds();
  for (const o of links()) if (cutChecks(o) && !o.cpSaid) { o.cpSaid = true; const q = SECTIONS.find(q => q.ob === o.id && q.cp); g.texts.push({ x: q.x + q.w / 2, y: q.y - 90, text: '🚧 Checkpoint on the road', t: -1 }); }
  // no gates anywhere else: doors from older saves become plain wall again
  for (const q of SECTIONS) if (q.door && !q.cp) { delete q.door; q.op = 0; NAV.kt = -1; }
  // trees and rocks don't stand in a corridor or through its walls
  const n = scenery.length, L = links(); if (L.length) scenery = scenery.filter(t => !L.some(o => linkParam(o, t.x, t.y)[1] < LINK_D + 38)); if (scenery.length !== n) sceneryVer++;
}
// checkpoint barriers lift when one of yours is close
function updateDoors(dt) {
  const U = SECTIONS.some(q => q.door) ? [g.hero.dead ? null : g.hero, g.lt && g.lt.hp > 0 ? g.lt : null, ...g.soldiers.filter(s => s.hp > 0), ...(g.dogs || []).filter(d => d.hp > 0), g.car, ...(g.bcars || []), ...(g.folk || []).flatMap(f => f.st === 'walk' ? f.men : [])].filter(Boolean) : [];
  for (const q of SECTIONS) if (q.door) { const x = q.x + q.w / 2, y = q.y + q.h / 2, hz = q.w >= q.h, r = q.cp ? (hz ? q.w : q.h) / 2 : 80, on = U.some(u => Math.abs(u.x - x) < (hz ? r : q.cp ? 60 : 80) && Math.abs(u.y - y) < (hz ? q.cp ? 60 : 80 : r)); q.op = clamp((q.op || 0) + (on ? 1 : -1) * dt * 4, 0, 1); }
}
function linkParam(o, x, y) {
  const P = o.link.lp; let best = 1e9, bp = 0, acc = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, ay] = P[i], [bx, by] = P[i + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, t = clamp(((x - ax) * dx + (y - ay) * dy) / (L * L), 0, 1), d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
    if (d < best) { best = d; bp = acc + t * L; }
    acc += L;
  }
  return [bp, best];
}
function linkPoint(o, t) {
  const P = o.link.lp; t = clamp(t, 0, o.link.len);
  for (let i = 0; i < P.length - 1; i++) {
    const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
    if (t <= L || i === P.length - 2) { const f = L ? Math.min(1, t / L) : 0; return [P[i][0] + (P[i + 1][0] - P[i][0]) * f, P[i][1] + (P[i + 1][1] - P[i][1]) * f]; }
    t -= L;
  }
  return P[P.length - 1];
}
// bases form a tree: each linked base's corridor runs to its parent (the main base, or another forward base)
const inNet = o => !!o.link || links().some(c => c.link.to === o || c.base === o);
const rootOf = n => netGroups().of.get(n);
const toMain = o => rootOf(o) === rootOf('main');
// which part of the linked network a point is in: the main base, a linked base, or along a corridor
function zoneAt(x, y) {
  if (x > C.x0 && x < C.x1 && y > C.y0 && y < C.y1) return { n: 'main' };
  for (const o of g.obs) if (inNet(o) && x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1) return { n: o };
  for (const c of links()) { const [t, d] = linkParam(c, x, y); if (d < LINK_D) return { c, t }; }
  return null;
}
// the next point to walk to so a soldier goes through gates and corridors instead of over walls
function navTo(s, tx, ty) {
  const sz = zoneAt(s.x, s.y), tz = zoneAt(tx, ty); if (!sz || !tz) return [tx, ty];
  const L = links(), A = c => c.link.to || 'main', B = linkFrom, goal = tz.n ? [[tz.n, 0]] : [[A(tz.c), tz.t], [B(tz.c), tz.c.link.len - tz.t]];
  if (rootOf(sz.n || B(sz.c)) !== rootOf(goal[0][0])) return [tx, ty];
  if (sz.n && sz.n === tz.n) return [tx, ty];
  if (sz.c && sz.c === tz.c) return Math.abs(sz.t - tz.t) < 60 ? [tx, ty] : linkPoint(sz.c, sz.t + Math.sign(tz.t - sz.t) * 70);
  // shortest way through the corridors, measured back from where he is going
  const D = new Map(goal), open = goal.map(q => q[0]);
  while (open.length) { open.sort((a, b) => D.get(a) - D.get(b)); const n = open.shift(); for (const c of L) { const m = A(c) === n ? B(c) : B(c) === n ? A(c) : null; if (!m) continue; const v = D.get(n) + c.link.len; if (v < (D.has(m) ? D.get(m) : 1e9)) { D.set(m, v); open.push(m); } } }
  if (sz.c) {
    const c = sz.c, a = (D.has(A(c)) ? D.get(A(c)) : 1e9) + sz.t, b = (D.has(B(c)) ? D.get(B(c)) : 1e9) + c.link.len - sz.t, up = b < a;
    if (up ? sz.t > c.link.len - 30 : sz.t < 30) { if (tz.n && tz.n === (up ? B(c) : A(c))) return [tx, ty]; } else return linkPoint(c, sz.t + (up ? 70 : -70));
  }
  const N = sz.n || (sz.t < 30 ? A(sz.c) : B(sz.c)); let best = null, bv = 1e9;
  for (const c of L) { const a = A(c) === N, b = B(c) === N; if (!a && !b) continue; const v = c === tz.c ? (a ? tz.t : c.link.len - tz.t) : c.link.len + (D.has(a ? B(c) : A(c)) ? D.get(a ? B(c) : A(c)) : 1e9); if (v < bv) { bv = v; best = [c, a]; } }
  if (!best) return [tx, ty];
  const [c, a] = best, [lt, ld] = linkParam(c, s.x, s.y); return ld < 35 ? linkPoint(c, lt + (a ? 70 : -70)) : a ? c.link.lp[0] : c.link.lp[c.link.lp.length - 1];
}
// where to stand to fight a zombie that is at a linked outpost or in a corridor
function netPoint(z, only) {
  for (const o of g.obs) {
    if (!inNet(o) || (only && o !== only)) continue;
    if (z.x > o.x0 - 100 && z.x < o.x1 + 100 && z.y > o.y0 - 100 && z.y < o.y1 + 100) return Object.assign([clamp(z.x, o.x0 + 50, o.x1 - 50), clamp(z.y, o.y0 + 45, o.y1 - 40)], { o });
  }
  for (const c of links()) { const o = linkFrom(c); if (only && o !== only) continue; const [t, d] = linkParam(c, z.x, z.y); if (d < LINK_D + 100) return Object.assign(linkPoint(c, t), { o }); }
  return null;
}
// ---------- carrying: place a new outpost, or pick up a tower and set it down somewhere else ----------
function towerSpotOk(x, y, s) {
  if (!openAt(x, y)) return false;
  if (x < MX0 + 60 || x > MX1 - 60 || y < MY0 + 110 || y > MY1 - 40) return false;
  if (distToPath(x, y, true) < 55 || Math.hypot(x - HQ.x, y - HQ.y) < 120 || Math.hypot(x - TABLE_POS.x, y - TABLE_POS.y) < 90) return false;
  if (g.structs.some(o => o !== s && Math.hypot(o.x - x, o.y - y) < 85)) return false;
  for (const q of SECTIONS) if (secLive(q) && rectDist(x, y, q) < 48) return false;
  for (const gid in GATES) if (rectDist(x, y, GATES[gid]) < 48) return false;
  if (currentPads().some(q => Math.hypot(q.x - x, q.y - y) < 70)) return false;
  if (Math.abs(x - heliPad().x) < HELI_PAD_R + 40 && Math.abs(y - heliPad().y) < HELI_PAD_R + 40) return false;
  if (Math.abs(x - carHome().x) < 90 && Math.abs(y - carHome().y) < 75) return false;
  if (g.obs.some(o => o.home && Math.abs(x - (o.x1 - 75)) < 90 && Math.abs(y - (o.y1 - 60)) < 75)) return false;
  return true;
}
const routeBtn = () => ({ x: W / 2, y: H - 225, w: 260, h: 56 });
function linkNear() { return null; }
// ---------- link planner: see every way a base can connect, tap one, build it ----------
const canLink = o => o.lvl >= 2 && !allJoined() && (inNet(o) || o.posts.every(id => g.done.has(id)));
function linkBase() { if (g.carry || g.pick || g.hero.dead) return null; const h = g.hero; return g.obs.find(o => canLink(o) && h.x > o.x0 - 60 && h.x < o.x1 + 60 && h.y > o.y0 - 60 && h.y < o.y1 + 60) || null; }
function openPick(o) {
  const opts = linkRoutes(o);
  if (!opts.length) {
    const N = netGroups(), full = [...'NSWE'].every(k => linkOpen(o.id + k)), nest = !full && findRoutes(o, q => N.of.get(q || 'main') !== N.of.get(o), true).length;
    g.banner = { text: 'NO WAY THROUGH', t: 0, col: '#ff7a3a', sub: full ? 'ALL 4 SIDES ARE USED · CONNECT FROM ANOTHER BASE' : nest ? 'A ☣ NEST IS IN THE WAY · DESTROY IT FIRST' : 'TRY FROM ANOTHER ★★ BASE' }; sfx('hit'); return;
  }
  g.pick = { o, opts, i: 0, k: opts[0].k, z0: ZOOM, view: 'all' }; g.joy = null; sfx('pay');
}
const pickBtns = () => ({ prev: { x: 48, y: H - 56, w: 64, h: 56 }, next: { x: W - 48, y: H - 56, w: 64, h: 56 }, build: { x: W / 2, y: H - 56, w: 230, h: 56 }, close: { x: W - 40, y: H - 172, w: 52, h: 48 },
  view: { x: 82, y: H - 236, w: 140, h: 44 }, out: { x: W - 88, y: H - 236, w: 48, h: 44 }, in: { x: W - 34, y: H - 236, w: 48, h: 44 } });
const PICK_TOP = 72, pickBot = () => H - 266;       // the part of the screen left for the map
const PICK_FAR = 0.2, pickFar = () => ZOOM < PICK_FAR;      // zoomed out: one marker per base instead of one per gate
// zoom around a point on the screen
function pickZoom(z, x, y) { const wx = g.cam.x + x / ZOOM, wy = g.cam.y + y / ZOOM; ZOOM = clamp(z, 0.05, 1); g.cam.x = wx - x / ZOOM; g.cam.y = wy - y / ZOOM; g.pick.view = 'free'; }
const baseBox = q => q || { x0: C.x0, x1: C.x1, y0: C.y0, y1: g.expanded ? EXP_Y1 : C.y1 };
const baseMid = q => { const b = baseBox(q); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; };
const baseTag = q => !q ? 'HQ' : q.home ? String(q.n).split(' ')[0].toUpperCase() : 'BASE ' + q.n;
function pickTap(p) {
  const P = g.pick, B = pickBtns(), inR = r => Math.abs(p.x - r.x) < r.w / 2 && Math.abs(p.y - r.y) < r.h / 2, n = P.opts.length;
  if (inR(B.close)) { closePick(); sfx('pay'); return; }
  if (inR(B.view)) { P.view = P.view === 'all' ? 'route' : 'all'; sfx('pay'); return; }
  if (inR(B.in)) { pickZoom(ZOOM * 1.35, W / 2, (PICK_TOP + pickBot()) / 2); return; }
  if (inR(B.out)) { pickZoom(ZOOM / 1.35, W / 2, (PICK_TOP + pickBot()) / 2); return; }
  if (inR(B.prev) || inR(B.next)) { P.i = (P.i + (inR(B.prev) ? n - 1 : 1)) % n; P.k = P.opts[P.i].k; if (P.view === 'free') P.view = 'route'; sfx('pay'); return; }
  if (inR(B.build)) {
    const pl = P.opts[P.i], cost = linkCost(pl);
    if (g.coins < cost) { sfx('hit'); g.texts.push({ x: g.hero.x, y: g.hero.y - 100, text: 'Need ● ' + cost, t: 0 }); return; }
    g.coins -= cost; joinBase(P.o, pl);
    refreshNet(); { const N = netGroups(); g.banner = { text: allJoined() ? 'ALL BASES CONNECTED!' : 'BASES LINKED!', t: 0, col: '#7dff6a', sub: N.best + ' OF ' + N.total + ' BASES CONNECTED · WALLS +' + Math.round((netMul() - 1) * 100) + '% · ' + netNext().toUpperCase() }; }
    for (const q of g.obs) q._lp = null; closePick(); sfx('build'); buzz(50); return;
  }
  if (p.y > pickBot()) return;
  if (!pickFar() && pickSides(P).some(([, pt]) => Math.hypot((pt[0] - g.cam.x) * ZOOM - p.x, (pt[1] - g.cam.y) * ZOOM - p.y) < 34)) { pickPoint(p, true); return; }   // a blue arrow: tap it, or drag from it to a ring
  P.down = { x: p.x, y: p.y, cx: g.cam.x, cy: g.cam.y, moved: false };
}
// two steps: tap a blue arrow on your base (where the corridor leaves), then a gold ring (the gate it joins). Dragging from one to the other works too.
function pickPoint(p, tap) {
  const P = g.pick, cs = window.R3D && R3D.ok ? R3D.cos : 1, scr = ([x, y]) => [(x - g.cam.x) * ZOOM, (y - g.cam.y) * ZOOM * cs];
  let best = null, bd = 56;
  if (pickFar()) {   // overview: tap a base for the shortest way to it, tap it again for another way
    let to, hit = false; bd = 48;
    for (const q of new Set(P.opts.map(o => o.to || null))) { const [sx, sy] = scr(baseMid(q)), b = baseBox(q), d = Math.hypot(Math.max(0, Math.abs(sx - p.x) - (b.x1 - b.x0) / 2 * ZOOM), Math.max(0, Math.abs(sy - p.y) - (b.y1 - b.y0) / 2 * ZOOM)) + Math.hypot(sx - p.x, sy - p.y) * 0.01; if (d < bd) { bd = d; to = q; hit = true; } }
    if (!hit) return false; const L = P.opts.map((q, j) => j).filter(j => (P.opts[j].to || null) === to), at = L.indexOf(P.i); P.i = L[at < 0 ? 0 : (at + 1) % L.length]; P.k = P.opts[P.i].k; sfx('pay'); return true;
  }
  for (const [k, pt] of pickSides(P)) { const [sx, sy] = scr(pt), d = Math.hypot(sx - p.x, sy - p.y); if (d < bd) { bd = d; best = { k }; } }
  for (const m of pickGates(P)) { const [sx, sy] = scr(pickEnd({ m })), d = Math.hypot(sx - p.x, sy - p.y); if (d < bd) { bd = d; best = { m }; } }
  if (!best) return false;
  const cur = P.opts[P.i];
  if (best.k) { P.drag = tap; if (best.k === cur.k) return true; P.k = best.k; const j = P.opts.findIndex(q => q.k === best.k && q.m === cur.m); P.i = j >= 0 ? j : P.opts.findIndex(q => q.k === best.k); sfx('pay'); return true; }
  const L = P.opts.map((q, j) => j).filter(j => P.opts[j].m === best.m && P.opts[j].k === P.k);
  if (!L.length) return true;
  P.i = L[(L.indexOf(P.i) + (P.opts[P.i].m === best.m && tap ? 1 : 0)) % L.length] ?? L[0]; if (tap) sfx('pay');
  return true;
}
const pickSides = P => { const o = {}; for (const q of P.opts) if (!o[q.k]) o[q.k] = q.pts[q.pts.length - 1]; return Object.entries(o); };
const pickGates = P => [...new Set(P.opts.filter(q => q.k === P.k).map(q => q.m))];
const pickEnd = pl => { const G = GATES[pl.m]; return [G.x + G.w / 2, G.y + G.h / 2]; };
function pickCam(dt) {
  const P = g.pick; if (P.view === 'free') return;
  const pl = P.opts[P.i], o = P.o, xs = [...pl.pts.map(p => p[0]), o.x0, o.x1], ys = [...pl.pts.map(p => p[1]), o.y0, o.y1];
  for (const b of P.view === 'all' ? [baseBox(null), ...g.obs, ...links().flatMap(c => c.link.rects)] : [baseBox(pl.to)]) { xs.push(b.x0, b.x1); ys.push(b.y0, b.y1); }
  const m = P.view === 'all' ? 120 : 90, x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, y0 = Math.min(...ys) - m, y1 = Math.max(...ys) + m, h = pickBot() - PICK_TOP, k = Math.min(1, dt * 6);
  ZOOM += (clamp(Math.min(W / (x1 - x0), h / (y1 - y0)), 0.05, 0.8) - ZOOM) * k;
  g.cam.x += ((x0 + x1) / 2 - W / 2 / ZOOM - g.cam.x) * k; g.cam.y += ((y0 + y1) / 2 - (PICK_TOP + h / 2) / ZOOM - g.cam.y) * k;
}
function closePick() { if (g.pick) ZOOM = g.pick.z0; g.pick = null; snapCam(); }
function drawPick() {
  const P = g.pick; if (!P) return;
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const u = 0.8 / ZOOM, far = pickFar();
  if (!far) P.opts.forEach((pl, j) => { if (j === P.i || pl.k !== P.k || pl.to !== P.opts[P.i].to) return; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 5 * u; ctx.setLineDash([16 * u, 14 * u]); ctx.beginPath(); pl.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); });
  ctx.setLineDash([]);
  const pl = P.opts[P.i];
  ctx.fillStyle = 'rgba(125,255,106,0.28)'; ctx.strokeStyle = 'rgba(125,255,106,0.95)'; ctx.lineWidth = far ? 2.5 * u : 4;
  for (let i = 0; i < pl.pts.length - 1; i++) { const R = legRect(pl.pts[i], pl.pts[i + 1], LINK_D); ctx.fillRect(R.x0, R.y0, R.x1 - R.x0, R.y1 - R.y0); ctx.strokeRect(R.x0, R.y0, R.x1 - R.x0, R.y1 - R.y0); }
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 6 * u; ctx.setLineDash([22 * u, 12 * u]); ctx.lineDashOffset = g.time * 60; ctx.beginPath(); pl.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.setLineDash([]);
  const pulse = 1 + 0.12 * Math.sin(g.time * 6), label = (t, x, y, col) => { ctx.font = '900 ' + Math.round(15 * u) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 5 * u; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y); };
  // where checkpoints will go: each road crossing the corridor, on both walls
  const drs = [];
  for (let i = 0; i < pl.pts.length - 1; i++) {
    const [ax, ay] = pl.pts[i], [bx, by] = pl.pts[i + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy); if (L < 120) continue;
    for (const e of EDGES) if (edgeOn(e)) for (let j = 0; j < e.pts.length - 1; j++) for (const sd of [1, -1]) {
      const ox = ax - dy / L * LINK_D * sd, oy = ay + dx / L * LINK_D * sd, [px, py] = e.pts[j], ex = e.pts[j + 1][0] - px, ey = e.pts[j + 1][1] - py, D = dx * ey - dy * ex, E = Math.hypot(ex, ey) || 1; if (Math.abs(D) / L / E < 0.45) continue;
      const t = ((px - ox) * ey - (py - oy) * ex) / D, v = ((px - ox) * dy - (py - oy) * dx) / D; if (t < 0 || t > 1 || v < 0 || v > 1) continue;
      const x = ox + dx * t, y = oy + dy * t; if (!zoneAt(x, y) && !drs.some(q => Math.hypot(q[0] - x, q[1] - y) < 100)) drs.push([x, y]);
    }
  }
  for (const [x, y] of drs) { ctx.fillStyle = '#20262e'; ctx.strokeStyle = '#7dff6a'; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(x, y, 17 * u, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.font = Math.round(19 * u) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🚧', x, y + u); }
  if (far) {   // overview: corridors you have, then every base with its name
    ctx.lineWidth = 5 * u; ctx.strokeStyle = 'rgba(125,215,255,0.95)'; for (const c of links()) { ctx.beginPath(); c.link.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); }
    const can = new Set(P.opts.map(q => q.to || null)), N = netGroups(), mine = N.of.get(P.o);
    for (const q of [null, ...g.obs]) {
      const b = baseBox(q), [x, y] = baseMid(q), me = q === P.o, on = (pl.to || null) === q, had = !me && N.of.get(q || 'main') === mine, ok = can.has(q), col = me ? '#4aa0ff' : on ? '#ffd24a' : had ? '#7dff6a' : ok ? '#ffd24a' : '#9aa3ad';
      ctx.lineWidth = (on || me ? 5 : 3) * u; ctx.strokeStyle = col; ctx.fillStyle = me ? 'rgba(47,140,255,0.4)' : on ? 'rgba(255,210,74,0.4)' : 'rgba(14,18,24,0.45)'; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      ctx.font = Math.round(22 * u) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = col; ctx.fillText(me ? '★' : had ? '✓' : ok ? '🔗' : '✕', x, y);
      label(me ? 'START' : baseTag(q), x, b.y1 + 11 * u, col);
    }
    ctx.textBaseline = 'alphabetic'; ctx.restore(); return;
  }
  // step 1: blue arrows on this base's sides
  const ARW = { N: -1.571, S: 1.571, W: 3.1416, E: 0 };
  for (const [k, [x, y]] of pickSides(P)) { const on = k === P.k, r = (on ? 30 : 24) * u;
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = on ? '#2f8cff' : 'rgba(30,60,110,0.9)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.rotate(ARW[k]); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(r * 0.6, 0); ctx.lineTo(-r * 0.35, -r * 0.45); ctx.lineTo(-r * 0.35, r * 0.45); ctx.closePath(); ctx.fill(); ctx.restore();
    if (on) label('START', x, y + r + 14 * u, '#8cc4ff'); }
  // step 2: gold rings on the gates this side can reach
  for (const m of pickGates(P)) { const [x, y] = pickEnd({ m }), on = m === pl.m, r = (on ? 30 * pulse : 22) * u;
    ctx.fillStyle = on ? '#ffd24a' : 'rgba(20,26,34,0.8)'; ctx.strokeStyle = on ? '#7a4a00' : '#ffd24a'; ctx.lineWidth = 5 * u; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.font = Math.round(r * 1.0) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🔗', x, y + 1);
    if (on) label('JOIN HERE', x, y - r - 14 * u, '#ffd24a'); }
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}
function drawPickHUD() {
  const P = g.pick; if (!P) return;
  const B = pickBtns(), pl = P.opts[P.i], cost = linkCost(pl), ok = g.coins >= cost;
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,14,20,0.9)'; rr(ctx, 8, H - 206, W - 16, 196, 20); ctx.fill();
  ctx.fillStyle = '#ffd24a'; ctx.font = '900 22px system-ui'; ctx.fillText('🔗 CONNECT ' + (P.o.home ? P.o.n + ' BASE' : 'FORWARD BASE ' + P.o.n), W / 2 - 20, H - 186);
  ctx.fillStyle = '#fff'; ctx.font = '800 18px system-ui'; { const t = SIDE_NAME[pl.k] + ' side  →  ' + baseTag(pl.to) + ' ' + SIDE_NAME[pl.m.slice(-1)] + ' gate  ·  ' + Math.round(pl.len / 10) + ' m'; ctx.font = '800 ' + Math.min(18, 18 * (W - 120) / ctx.measureText(t).width) + 'px system-ui'; ctx.fillText(t, W / 2 - 22, H - 158); }
  ctx.fillStyle = '#bbb'; ctx.font = '700 14px system-ui'; ctx.fillText(pickFar() ? 'Tap a 🔗 base to join it · tap again = other way' : '① tap a 🔵 arrow (start)   ② tap a 🔗 ring (join)', W / 2, H - 107);
  { const N = netGroups(); ctx.fillStyle = '#9fe8a0'; ctx.font = '800 14px system-ui'; ctx.fillText(N.best > 1 ? N.best + ' of ' + N.total + ' bases connected · ' + netNext() : N.total + ' bases to connect · ' + netNext(), W / 2 - 24, H - 133); }
  const btn = (r, col, txt, f) => { ctx.fillStyle = col; rr(ctx, r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, 16); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = f; ctx.fillText(txt, r.x, r.y + 1); };
  btn(B.prev, 'rgba(60,70,90,0.95)', '◀', '900 26px system-ui'); btn(B.next, 'rgba(60,70,90,0.95)', '▶', '900 26px system-ui');
  btn(B.build, ok ? 'rgba(40,150,60,0.96)' : 'rgba(90,90,90,0.9)', 'BUILD  ● ' + cost, '900 22px system-ui');
  btn(B.close, 'rgba(160,50,50,0.95)', '✕', '900 24px system-ui');
  btn(B.view, 'rgba(30,60,110,0.95)', P.view === 'all' ? '🎯 My route' : '🗺 All bases', '900 17px system-ui');
  btn(B.out, 'rgba(30,60,110,0.95)', '−', '900 28px system-ui'); btn(B.in, 'rgba(30,60,110,0.95)', '+', '900 28px system-ui');
  const n = String(Math.round(g.coins)); ctx.font = '900 24px system-ui'; const tw = ctx.measureText(n).width; ctx.fillStyle = 'rgba(10,14,20,0.8)'; rr(ctx, W - tw - 62, 16, tw + 50, 38, 19); ctx.fill(); coinIcon(W - tw - 40, 35, 12); ctx.fillStyle = '#ffe680'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(n, W - 22, 36);
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
const carryBtns = () => ({ place: { x: W / 2 - 40, y: H - 150, w: 210, h: 60 }, cancel: { x: W / 2 + 112, y: H - 150, w: 60, h: 60 } });
function nearTower() {
  if (g.carry || g.hero.dead) return null;
  let b = null, bd = 75;
  for (const s of g.structs) if (s.kind === 'tower' && !s.broken) { const d = Math.hypot(s.x - g.hero.x, s.y - g.hero.y); if (d < bd) { bd = d; b = s; } }
  return b;
}
const carrySpot = () => g.carry.kind === 'ob' || g.carry.kind === 'trench' || g.carry.kind === 'wire' ? [Math.round(g.hero.x), Math.round(g.hero.y)] : [Math.round(g.hero.x), Math.round(g.hero.y + 34)];
function carryValid() { if (!g.carry) return false; const [x, y] = carrySpot(); return g.carry.kind === 'trench' ? trenchOk(x, y) : g.carry.kind === 'wire' ? wireOk(x, y) : TWR(g.carry.kind) ? towerSpotOk(x, y) : g.carry.kind === 'ob' ? obValid(obBox(x, y)) : towerSpotOk(x, y, g.carry.s); }
function pickTower(s) { g.carry = { kind: 'tower', s, ox: s.x, oy: s.y }; s.carried = true; s.beam = null; sfx('pay'); }
function carryPlace() {
  const c = g.carry; if (!c) return false;
  if (!carryValid()) { sfx('hit'); return false; }
  const [x, y] = carrySpot();
  if (c.kind === 'trench') digTrench(x, y);
  else if (c.kind === 'wire') layWire(x, y);
  else if (TWR(c.kind)) { placeFort(c.kind, x, y, c.cost); g.banner = { text: c.kind === 'pill' ? '🛡 PILLBOX BUILT' : c.kind === 'sniper' ? '🎯 SNIPER NEST BUILT' : '🗼 WATCHTOWER BUILT', t: 0, col: '#7dff6a', sub: c.kind === 'pill' ? 'CONCRETE: VERY HARD TO KNOCK DOWN' : c.kind === 'sniper' ? 'THE MARKSMAN PICKS OFF THE TOUGHEST ZOMBIES FAR OUT' : 'TOWERS AND TRENCHES NEARBY SHOOT 20% FURTHER · LIGHTS THE NIGHT' }; }
  else if (c.kind === 'ob') { const o = placeOutpost(x, y, c.parent); tryMerge(o); }
  else { const s = c.s, o = obAt(x, y); s.carried = false; s.x = x; s.y = y; s.ob = o ? o.id : null; s.pop = 0; g.fx.push({ k: 'pillar', x, y, t: 0, life: 1.1 }); sfx('build'); buzz(25); }
  g.carry = null; return true;
}
function carryCancel() {
  const c = g.carry; if (!c) return;
  if (c.kind === 'ob' || FORTS[c.kind]) g.coins += c.cost; else { c.s.carried = false; c.s.x = c.ox; c.s.y = c.oy; }
  g.carry = null; sfx('pay');
}
function drawCarryHUD() {
  const B = carryBtns(), nt = nearTower(), p = B.place, lk = linkNear();
  if (g.pick) { drawPickHUD(); return; }
  const lb = linkBase(); if (lb) { const r = routeBtn(); ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(40,150,60,0.94)'; rr(ctx, r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, 16); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 20px system-ui'; ctx.fillText('🔗 CONNECT BASES', r.x, r.y + 1); ctx.restore(); ctx.textBaseline = 'alphabetic'; }
  if (!g.carry && !nt) return;
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (g.carry) {
    const ok = carryValid();
    ctx.fillStyle = ok ? '#2fbf4a' : '#8a3a3a'; rr(ctx, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 16); ctx.fill();
    if (ok) { ctx.strokeStyle = 'rgba(255,230,120,' + (0.5 + 0.5 * Math.sin(g.time * 5)) + ')'; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.font = '900 21px system-ui'; ctx.fillText(ok ? 'PLACE HERE' : "CAN'T PLACE HERE", p.x, p.y + 1);
    const c = B.cancel; ctx.fillStyle = 'rgba(0,0,0,0.65)'; rr(ctx, c.x - c.w / 2, c.y - c.h / 2, c.w, c.h, 16); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 26px system-ui'; ctx.fillText('✕', c.x, c.y + 1);
  } else {
    ctx.fillStyle = 'rgba(30,110,190,0.92)'; rr(ctx, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 16); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 20px system-ui'; ctx.fillText('✥ MOVE TOWER', p.x, p.y + 1);
  }
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function drawCarryGround() {
  if (!g.carry) return;
  const ok = carryValid(), [x, y] = carrySpot();
  ctx.save(); ctx.fillStyle = ok ? 'rgba(125,255,106,0.18)' : 'rgba(255,70,60,0.2)'; ctx.strokeStyle = ok ? '#7dff6a' : '#ff4a3a'; ctx.lineWidth = 5; ctx.setLineDash([18, 12]); ctx.lineDashOffset = -g.time * 40;
  if (g.carry.kind === 'ob') { const b = obBox(x, y); ctx.fillRect(b.x0, b.y0, OB_W, OB_H); ctx.strokeRect(b.x0, b.y0, OB_W, OB_H);
    const M = ok && mergeTarget(b); if (M) { const U = M.U; ctx.strokeStyle = '#ffd24a'; ctx.setLineDash([10, 10]); ctx.strokeRect(U.x0, U.y0, U.x1 - U.x0, U.y1 - U.y0); ctx.setLineDash([]); ctx.font = '900 30px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText('MERGES WITH ' + M.H.n + ' BASE', (b.x0 + b.x1) / 2, b.y0 - 24); ctx.fillStyle = '#ffd24a'; ctx.fillText('MERGES WITH ' + M.H.n + ' BASE', (b.x0 + b.x1) / 2, b.y0 - 24); } }
  else if (g.carry.kind === 'trench' || g.carry.kind === 'wire') { const a = trenchAng(x, y); ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillRect(-TR_LEN / 2, -22, TR_LEN, 44); ctx.strokeRect(-TR_LEN / 2, -22, TR_LEN, 44); ctx.restore(); }
  else { ctx.beginPath(); ctx.ellipse(x, y, 52, 24, 0, 0, 6.283); ctx.fill(); ctx.stroke(); }
  ctx.restore();
}
// stone platforms along the roads: build a cannon or a machine gun on each
const SPOTS = [
  ['sM1', 'cannon', 620, 1160, 90], ['sM2', 'mg', 1180, 1160, 90], ['sW4', 'cannon', 170, 1980, 80], ['sE4', 'cannon', 1630, 1980, 80],
  ['sSW2', 'mg', 460, 2190, 80], ['sSE2', 'mg', 1340, 2180, 80], ['sW2', 'cannon', 140, 1700, 110], ['sE2', 'cannon', 1730, 1560, 110],
  ['sSW', 'cannon', 330, 2370, 110], ['sSE', 'mg', 1480, 2400, 110], ['sW3', 'mg', 470, 1130, 120], ['sE3', 'cannon', 1370, 1150, 120],
  ['sH1', 'cannon', 680, 1110, 130], ['sA1', 'mg', 700, 640, 150], ['sB2', 'cannon', 1100, 700, 150],
].map(([id, type, x, y, cost]) => ({ id, type, x, y, cost }));
for (const q of SPOTS) Object.assign(q, { kind: 'tower', spot: true, name: q.type === 'mg' ? 'Machine Gun' : 'Cannon' });
const TABLE_POS = { x: 1030, y: 2000 };
const TOWER = {
  mg:      { kt: 'mg', range: 320, dmg: l => 1.3 + 0.6 * l, rate: l => 5 + 2.5 * (l - 1) },
  cannon:  { kt: 'cannon', range: 400, dmg: l => 9 * l, rate: l => 0.55 + 0.1 * l, splash: 70 },
  gun:     { art: 'tower_gun', face: -1, range: 300, dmg: l => 1.6 + 0.8 * l, rate: l => 3 + 3 * (l - 1) },
  laser:   { art: 'tower_laser', face: 1, range: 330, dps: l => 8 * l },
  missile: { art: 'tower_missile', face: 1, range: 430, dmg: l => 9 * l, rate: () => 0.8, splash: 75 },
  tesla:   { art: 'tower_tesla', face: 1, range: 250, dmg: l => 4 * l, rate: () => 1.1, chain: 4 },
  sniper:  { range: 760, dmg: l => 26 * l, rate: l => 0.5 + 0.12 * l },               // picks off the toughest zombie in sight
  mortar:  { range: 1000, dmg: l => 12 * l, rate: l => 0.3 + 0.07 * l, splash: 120 },   // lobs shells into the thickest crowd
  light:   { range: 600, dmg: () => 0, rate: () => 1 },                                // searchlight: lights up the night
  pill:    { range: 300, dmg: l => 1.8 + 0.8 * l, rate: l => 6 + 2 * (l - 1) },         // concrete pillbox: a machine gun nest that takes a beating
  watch:   { range: 320, dmg: () => 0, rate: () => 1 },                                // watchtower: spots for everything around it
};
const GUNS = [
  { name: 'Pistol', dmg: 2, rate: 3.2, range: 250, n: 1, col: '#ffe08a' },
  { name: 'Rifle', dmg: 2.6, rate: 6.5, range: 285, n: 1, col: '#ffd34d', cost: 100 },
  { name: 'Minigun', dmg: 2.6, rate: 12, range: 305, n: 2, col: '#ffb02e', cost: 240 },
  { name: 'Plasma Gun', dmg: 5, rate: 12, range: 330, n: 2, col: '#7fe8ff', cost: 500 },
];
const ZT = {
  walker: { hp: 5, sp: 52, w: 46, dmg: 8, coins: 2 },
  runner: { hp: 3.5, sp: 88, w: 44, dmg: 6, coins: 2 },
  brute:  { hp: 32, sp: 36, w: 64, dmg: 22, coins: 6 },
  wrecker: { hp: 16, sp: 58, w: 54, dmg: 16, coins: 4 },     // goes for your towers
  exploder: { hp: 7, sp: 74, w: 46, dmg: 0, coins: 3 },      // runs at a wall and blows up
  spitter: { hp: 9, sp: 46, w: 44, dmg: 5, coins: 3 },       // spits acid at walls from range
  nest:    { hp: 420, sp: 0, w: 120, dmg: 0, coins: 40 },     // doesn't move: pumps out zombies and spreads infection
  boss:   { hp: 280, sp: 26, w: 104, dmg: 60, coins: 30 },
};

// ---------- canvas / scaling ----------
const canvas = document.getElementById('game');
let ctx = canvas.getContext('2d');   // swapped for the ground texture while the 3D view draws ground markings
let H = 960, scale = 1, dpr = 1;
function layout() {
  const cw = window.innerWidth, ch = window.innerHeight;
  H = Math.round(Math.min(1250, Math.max(760, W * ch / cw)));
  scale = Math.min(cw / W, ch / H);
  dpr = Math.min(window.devicePixelRatio || 1, document.getElementById('g3d') ? 2 : 2.5);
  canvas.style.width = Math.round(W * scale) + 'px';
  canvas.style.height = Math.round(H * scale) + 'px';
  canvas.width = Math.round(W * scale * dpr);
  canvas.height = Math.round(H * scale * dpr);
  const r = canvas.getBoundingClientRect(), pb = document.getElementById('pauseBtn');
  pb.style.left = (r.left + 10 * scale) + 'px'; pb.style.top = (r.top + 12 * scale) + 'px';
  if (window.R3D) R3D.layout(r, dpr);
}
window.addEventListener('resize', layout);

// ---------- assets ----------
const IMG = {}, ART = {}, CH = {};
const artSrc = n => (window.ASSET_DATA && window.ASSET_DATA['art/' + n]) || 'art/' + n + '.png';
const assetSrc = n => (window.ASSET_DATA && window.ASSET_DATA['assets/' + n]) || 'assets/' + n + '.png';
function loadImg(src) { return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }
function loadAll() {
  const art = Object.entries(window.ART_INFO || {}).flatMap(([k, info]) => {
    ART[k] = { origin: info.origin, anims: {} };
    const ps = [loadImg(artSrc(k)).then(im => { ART[k].img = im; })];
    for (const [an, v] of Object.entries(info.anims)) { ART[k].anims[an] = { n: v.n, fps: v.fps, loop: v.loop }; ps.push(loadImg(artSrc(k + '_' + an)).then(im => { ART[k].anims[an].img = im; })); }
    return ps;
  });
  const chars = ['walker', 'runner', 'brute', 'wrecker', 'exploder', 'spitter', 'boss', 'hero', 'soldier1', 'soldier2', 'soldier3', 'soldier4', 'commander', 'lt', 'elite'].map(k => loadImg(artSrc('ch_' + k)).then(im => { CH[k] = { img: im, hit: null }; }));
  const net = ['net_boom1', 'net_boom2', 'net_flash', 'net_blood', 'net_coin', 'kt_mg_base', 'kt_mg_rot', 'kt_cannon_base', 'kt_cannon_rot'].map(n => loadImg(artSrc(n)).then(im => { IMG[n] = im; }));
  const veh = Object.keys((window.VEH_INFO || { s: {} }).s).map(k => loadImg((window.ASSET_DATA && window.ASSET_DATA['art/veh_' + k]) || 'art/veh_' + k + '.webp').then(im => { VEHS[k] = im; }));
  return Promise.all([...veh, ...net, ...['splat', 'splat2'].map(n => loadImg(assetSrc(n)).then(im => { IMG[n] = im; })), ...art, ...chars]);
}
// one frame of a horizontal strip, centred at (x, y)
function strip(k, frame, fw, x, y, w, h, rot, alpha) {
  const im = IMG[k]; if (!im) return false;
  const n = Math.floor(im.width / fw), f = clamp(Math.floor(frame), 0, n - 1);
  ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); if (alpha != null) ctx.globalAlpha *= alpha;
  ctx.drawImage(im, f * fw, 0, fw, im.height, -w / 2, -h / 2, w, h); ctx.restore();
  return true;
}
const stripN = (k, fw) => IMG[k] ? Math.floor(IMG[k].width / fw) : 1;
function tinted(img, color, alpha) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'source-atop'; x.globalAlpha = alpha; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  return c;
}
const ART_FS = 192;
// ---------- vehicles: pictures rendered from the same models the 3D view uses, one per direction ----------
const VEHS = {};
// a frame of a vehicle sheet with its ground point at (x, y)
function vehFrame(k, f, x, y, s = 1, alpha) {
  const I = window.VEH_INFO, q = I && I.s[k], im = vehLook(k); if (!q || !im) return; f = ((f % q.n) + q.n) % q.n; const z = s / I.px;
  if (alpha != null) { ctx.save(); ctx.globalAlpha *= alpha; } ctx.drawImage(im, (f % q.c) * q.w, Math.floor(f / q.c) * q.h, q.w, q.h, x - q.ax * z, y - q.ay * z, q.w * z, q.h * z); if (alpha != null) ctx.restore();
}
const dirOf = (a, n) => Math.round(a / 6.28319 * n);
const VEH_GUN = { jeep: [-24, 43], apc: [-16, 57], tank: [-4, 37], art: [-20, 29] };   // where the turret sits: forward, up (baked in)
const VEH_SHADOW = { jeep: [48, 24], apc: [68, 36], tank: [70, 42], art: [66, 40], mech: [40, 34], drone: [30, 26], heli: [70, 26] };
// o: { gun: turret angle, kick: recoil 0-1, walk, moving, spin, alt, s: scale }
function drawVeh(k, x, y, a, o = {}) {
  const s = o.s || 1, alt = o.alt || 0, sh = VEH_SHADOW[k], bob = o.moving ? Math.sin(g.time * 22) * 0.7 : 0;
  if (sh && !o.flat) { ctx.save(); ctx.translate(x + 8 * s + alt * 0.4, y + 5 * s + alt * 0.12); ctx.scale(1, 0.72); ctx.rotate(a); ctx.fillStyle = 'rgba(0,0,0,' + (alt ? 0.2 : 0.3) + ')'; ctx.beginPath(); ctx.ellipse(0, 0, sh[0] * s, sh[1] * s, 0, 0, 6.283); ctx.fill(); ctx.restore(); }
  const Y = y - alt * 0.82, ga = o.gun == null ? a : o.gun;
  if (k === 'mech') { const ph = o.moving ? Math.floor((o.walk || 0) / 1.571) : 0; vehFrame('mech_legs', ((dirOf(a, 8) % 8 + 8) % 8) * 4 + ((ph % 4) + 4) % 4, x, Y, s); vehFrame('mech_gun', dirOf(ga, 16), x - Math.cos(ga) * (o.kick || 0) * 2, Y - (o.moving ? Math.abs(Math.sin((o.walk || 0))) * 2 : 0), s); return; }
  if (k === 'drone') { vehFrame('drone_body', ((dirOf(a, 8) % 8 + 8) % 8) * 2 + (Math.floor(g.time * 30) & 1), x, Y, s); return; }
  if (k === 'heli') { vehFrame('heli_body', dirOf(a, 16), x, Y, s); ctx.save(); ctx.fillStyle = 'rgba(30,32,28,0.14)'; ctx.beginPath(); const rx = x - Math.cos(a) * 8 * s, ry = Y - Math.sin(a) * 4.6 * s; ctx.ellipse(rx, ry - 59 * s, 78 * s, 45 * s, 0, 0, 6.283); ctx.fill(); ctx.restore(); vehFrame('heli_rotor', Math.floor((o.spin || 0) / 0.314), rx, ry, s); return; }
  vehFrame(k + '_body', dirOf(a, 16), x, Y + bob, s);
  const p = VEH_GUN[k]; if (p) { const r = (o.kick || 0) * (k === 'jeep' ? 1.5 : 6); vehFrame(k + '_gun', dirOf(ga, 16), x + (Math.cos(a) * p[0] - Math.cos(ga) * r) * s, Y + bob + (Math.sin(a) * p[0] - Math.sin(ga) * r) * 0.57 * s, s); }
}
const flat3d = () => !!(window.R3D && R3D.ok && R3D.vehicles);   // the 3D view draws the vehicles itself
function drawArt(k, x, y, w, o = {}) {
  const a = ART[k]; if (!a) return;
  let img = a.img, sx = 0;
  if (o.anim && a.anims[o.anim] && a.anims[o.anim].img) { img = a.anims[o.anim].img; sx = Math.min(a.anims[o.anim].n - 1, o.frame || 0) * img.height; }
  if (!img) return;
  const fs = img.height;
  const s = w / 256;
  ctx.save(); ctx.translate(x, y); if (o.flip) ctx.scale(-1, 1);
  if (o.alpha != null) ctx.globalAlpha *= o.alpha;
  ctx.drawImage(img, sx, 0, fs, fs, -a.origin[0] * s, -a.origin[1] * s, w, w);
  ctx.restore();
}
// character sheets: 4 rows (SE, SW, NE, NW) × 4 frames of 80×104
// o (people only): { u: the unit, to animate it (bob and lean when moving, breathing when still, recoil when firing), gear: 'commander' | 'lt' }
function drawChar(k, x, fy, w, frame, ang, hit, o) {
  const sh = CH[k]; if (!sh || !sh.img) return;
  if (hit && !sh.hit) sh.hit = tinted(sh.img, k === 'boss' ? '#ff1a1a' : '#ffffff', k === 'boss' ? 0.55 : 0.65);
  const ca = Math.cos(ang), sa = Math.sin(ang), row = (sa < -0.25 ? 2 : 0) + (ca < 0 ? 1 : 0);
  const sc = w / 46 * 0.62, dw = 80 * sc, dh = 104 * sc, cw = sh.img.width / 4, chh = sh.img.height / 4;
  let col = ((frame % 4) + 4) % 4;
  if (!o) { ctx.drawImage(hit ? sh.hit : sh.img, col * cw, row * chh, cw, chh, x - dw / 2, fy - dh + 5 * sc, dw, dh); return; }
  const u = o.u || {}, t = g.time, mv = u.lx != null && Math.hypot(u.x - u.lx, u.y - u.ly) > 0.4; u.lx = u.x; u.ly = u.y;
  const fire = u.shotT != null && t - u.shotT < 0.09, back = row >= 2, side = ca < 0 ? -1 : 1;
  ctx.save(); ctx.translate(x, fy);
  if (mv) { ctx.translate(0, -Math.abs(Math.sin(frame * 1.571)) * 2.6 * sc); ctx.transform(1, 0, -0.07 * side, 1, 0, 0); }
  else { col = 0; ctx.scale(1, 1 + 0.018 * Math.sin(t * 3 + (u.i || 0))); }
  if (fire) ctx.translate(-ca * 3 * sc, -sa * 1.5 * sc);
  if (o.zed) { ctx.rotate(Math.sin(t * (u.type === 'runner' ? 9 : 4) + (u.off || 0)) * (u.type === 'brute' || u.giant ? 0.04 : 0.08)); if (hit) ctx.translate(-ca * 5 * sc, -4 * sc); }
  const L0 = -dw / 2, T0 = -dh + 5 * sc, P = (px, py) => [L0 + px * sc, T0 + py * sc];
  // the commander's cape: behind him when he faces us, over his back when he walks away
  const cape = () => { const sw = Math.sin(t * 3 + frame) * 3 + (mv ? -side * 5 : 0), [ax, ay] = back ? P(30, 31) : P(27, 30), [bx] = back ? P(50, 31) : P(53, 30), [, cy] = P(0, back ? 68 : 76);
    ctx.fillStyle = back ? '#b01c28' : '#7a1018'; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, ay); ctx.quadraticCurveTo(bx + 4 * sc, (ay + cy) / 2, bx + (4 + sw) * sc, cy); ctx.lineTo(ax + (-4 + sw) * sc, cy); ctx.quadraticCurveTo(ax - 4 * sc, (ay + cy) / 2, ax, ay); ctx.fill();
    ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 1.2 * sc; ctx.beginPath(); ctx.moveTo(ax + (-4 + sw) * sc, cy); ctx.lineTo(bx + (4 + sw) * sc, cy); ctx.stroke(); };
  ctx.drawImage(hit ? sh.hit : sh.img, col * cw, row * chh, cw, chh, L0, T0, dw, dh);
  if (o.gear === 'commander') {
    // red beret, pulled down to one side, with a gold badge
    const [hx, hy] = P(40, 12); ctx.save(); ctx.translate(hx, hy); ctx.rotate(-0.22 * side);
    ctx.fillStyle = '#c41e2c'; ctx.beginPath(); ctx.ellipse(side * 2 * sc, 0, 14 * sc, 6.5 * sc, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#e8343f'; ctx.beginPath(); ctx.ellipse(side * 6 * sc, -2.5 * sc, 7 * sc, 3.5 * sc, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#5a0a10'; ctx.fillRect(-12 * sc, 3.5 * sc, 24 * sc, 2 * sc);
    if (!back) { ctx.fillStyle = '#ffd24a'; ctx.beginPath(); ctx.arc(-side * 6 * sc, 1 * sc, 2.4 * sc, 0, 6.283); ctx.fill(); }
    ctx.restore();
  } else if (o.gear === 'lt') {
    // officer's peaked cap and gold shoulder boards
    const [hx, hy] = P(40, 12);
    ctx.fillStyle = '#1c2850'; ctx.beginPath(); ctx.ellipse(hx, hy - 1 * sc, 14 * sc, 6 * sc, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#26366a'; ctx.fillRect(hx - 11 * sc, hy, 22 * sc, 6 * sc);
    ctx.fillStyle = '#ffd24a'; ctx.fillRect(hx - 11 * sc, hy + 3 * sc, 22 * sc, 2 * sc);
    if (!back) { ctx.fillStyle = '#0c0c10'; ctx.beginPath(); ctx.ellipse(hx + side * 2 * sc, hy + 6.5 * sc, 11 * sc, 3 * sc, 0, 0, 3.1416); ctx.fill(); ctx.fillStyle = '#ffd24a'; ctx.beginPath(); ctx.arc(hx, hy + 1 * sc, 2 * sc, 0, 6.283); ctx.fill(); }
    ctx.fillStyle = '#ffd24a'; for (const px of [27, 53]) { const [ex, ey] = P(px, 31); ctx.fillRect(ex - 3.5 * sc, ey - 1.5 * sc, 7 * sc, 3 * sc); }
  }
  // a gold glint of brass when firing
  if (fire && Math.random() < 0.5) { const [ex, ey] = P(40 + side * 8, 46); ctx.fillStyle = '#ffd24a'; ctx.fillRect(ex - side * (t * 900 % 8) * sc, ey - (t * 700 % 6) * sc, 2 * sc, 1.2 * sc); }
  ctx.restore();
}

// ---------- save ----------
const SAVE_KEY = 'lastgate_save_v2';
let save = { sound: true, best: 0 };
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
  const gap = { shot: 0.05, die: 0.05, coin: 0.05, pay: 0.06, boom: 0.08, zap: 0.08, laser: 0.3, hit: 0.2 }[name] || 0;
  if (lastSnd[name] && now - lastSnd[name] < gap) return;
  lastSnd[name] = now;
  const gn = actx.createGain(); gn.connect(actx.destination);
  const noise = (dur, freq, vol, type = 'bandpass') => {
    const s = actx.createBufferSource(); s.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    s.connect(f); f.connect(gn);
    gn.gain.setValueAtTime(vol, now); gn.gain.exponentialRampToValueAtTime(0.001, now + dur);
    s.start(now); s.stop(now + dur);
  };
  const tone = (f0, f1, dur, vol, type = 'square') => {
    const o = actx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + dur);
    o.connect(gn); gn.gain.setValueAtTime(vol, now); gn.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.start(now); o.stop(now + dur);
  };
  switch (name) {
    case 'shot': noise(0.06, 2200, 0.08); break;
    case 'die': tone(180, 60, 0.15, 0.07, 'sawtooth'); break;
    case 'coin': tone(1100, 1700, 0.07, 0.045, 'triangle'); break;
    case 'pay': tone(700, 1200, 0.05, 0.04, 'triangle'); break;
    case 'boom': noise(0.5, 500, 0.45, 'lowpass'); break;
    case 'build': noise(0.25, 600, 0.3, 'lowpass'); tone(400, 900, 0.25, 0.08, 'triangle'); break;
    case 'deny': tone(200, 140, 0.12, 0.06, 'square'); break;
    case 'wave': tone(220, 330, 0.5, 0.08, 'sawtooth'); break;
    case 'lose': tone(300, 70, 0.9, 0.12, 'sawtooth'); break;
    case 'hit': tone(120, 50, 0.25, 0.12, 'square'); break;
    case 'zap': noise(0.12, 4000, 0.12, 'highpass'); tone(1800, 300, 0.1, 0.04, 'sawtooth'); break;
    case 'laser': tone(900, 880, 0.3, 0.02, 'sawtooth'); break;
    case 'missile': noise(0.25, 1200, 0.1); break;
    case 'chop': noise(0.09, 170, 0.22, 'lowpass'); break;
  }
}
function buzz(ms) { try { if (save.sound && navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

// ---------- helpers ----------
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
function rr(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function circle(x, y, r, fill, stroke, lw = 2) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function octagon(cx, cy, rx, ry) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; ctx.lineTo(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); }
  ctx.closePath();
}
const inside = p => p.x > C.x0 && p.x < C.x1 && p.y > C.y0 + 10 && p.y < C.y1;
const nearMain = z => inside(z) || (z.x > C.x0 - 170 && z.x < C.x1 + 170 && z.y > C.y0 - 170 && z.y < C.y1 + 170);
const easeBack = t => { t = clamp(t, 0, 1); const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
// push a circle out of a rectangle
function pushOut(p, r, R) {
  const nx = clamp(p.x, R.x, R.x + R.w), ny = clamp(p.y, R.y, R.y + R.h);
  const dx = p.x - nx, dy = p.y - ny, d = Math.hypot(dx, dy);
  if (d >= r) return;
  if (d > 0.01) { p.x = nx + dx / d * r; p.y = ny + dy / d * r; return; }
  // centre inside the rect: push out the shortest way
  const l = p.x - R.x, rt = R.x + R.w - p.x, t = p.y - R.y, b = R.y + R.h - p.y, m = Math.min(l, rt, t, b);
  if (m === l) p.x = R.x - r; else if (m === rt) p.x = R.x + R.w + r; else if (m === t) p.y = R.y - r; else p.y = R.y + R.h + r;
}
// where a corridor meets a base the gate is removed: the two bases become one walled area
const linkOpen = gid => links().some(c => c.link && (c.link.m === gid || linkFrom(c).id + c.link.k === gid));
const gateUp = gid => !!(g.gates[gid] && g.gates[gid].hp > 0) && !linkOpen(gid);
const lerpAngle = (a, b, t) => { const d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI; return a + d * Math.min(1, t); };
const angDiff = (a, b) => Math.abs(((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
const wallUp = id => g.walls.has(id);
// does the move from (ax,ay) to (bx,by) pass through rect R grown by m?
// ---------- pathfinding for your own people and vehicles: walls block, gates let them through ----------
const NAV = { cs: 40, w: 0, h: 0, blk: null, key: '', kt: -1 };
function navWalls() { const out = []; for (const q of SECTIONS) if (g.walls.has(q.id) && secLive(q) && !q.door) out.push(q); return out; }
function navGrid() {
  if (NAV.kt === g.time && NAV.blk) return NAV;
  NAV.kt = g.time;
  const W_ = navWalls(); let key = W_.length + ':'; for (const q of W_) key += (q.x + q.y * 7 + q.w * 13) | 0;
  if (key === NAV.key && NAV.blk) return NAV;
  NAV.key = key; NAV.walls = W_;
  const cs = NAV.cs; NAV.w = Math.ceil((MX1 - MX0) / cs); NAV.h = Math.ceil((MY1 - MY0) / cs); NAV.blk = new Uint8Array(NAV.w * NAV.h);
  for (const q of W_) {
    const m = 18, i0 = Math.max(0, Math.floor((q.x - m - MX0) / cs)), i1 = Math.min(NAV.w - 1, Math.floor((q.x + q.w + m - MX0) / cs)), j0 = Math.max(0, Math.floor((q.y - m - MY0) / cs)), j1 = Math.min(NAV.h - 1, Math.floor((q.y + q.h + m - MY0) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const cx = MX0 + (i + 0.5) * cs, cy = MY0 + (j + 0.5) * cs; if (cx > q.x - m && cx < q.x + q.w + m && cy > q.y - m && cy < q.y + q.h + m) NAV.blk[j * NAV.w + i] = 1; }
  }
  // gates are narrower than two squares: open the squares under each one and walk through its middle
  NAV.alt = new Map();
  for (const k in GATES) {
    const G = GATES[k], gx = G.x + G.w / 2, gy = G.y + G.h / 2; if (W_.some(q => gx > q.x - 6 && gx < q.x + q.w + 6 && gy > q.y - 6 && gy < q.y + q.h + 6)) continue;
    const n = (G.horiz ? G.h : G.w) / 2 + 22;
    for (let d = -n; d <= n; d += 10) { const x = G.horiz ? gx : gx + d, y = G.horiz ? gy + d : gy, i = Math.floor((x - MX0) / cs), j = Math.floor((y - MY0) / cs); if (i < 0 || j < 0 || i >= NAV.w || j >= NAV.h) continue; NAV.blk[j * NAV.w + i] = 0; NAV.alt.set(j * NAV.w + i, G.horiz ? [gx, MY0 + (j + 0.5) * cs] : [MX0 + (i + 0.5) * cs, gy]); }
  }
  return NAV;
}
function clearLine(ax, ay, bx, by, r) { for (const q of navGrid().walls) if (segHitsRect(ax, ay, bx, by, q, r)) return false; return true; }
function navPath(ax, ay, bx, by, r = 14) {
  const N = navGrid(); if (clearLine(ax, ay, bx, by, r)) return [[bx, by]];
  const cs = N.cs, W_ = N.w, H_ = N.h, B = N.blk;
  const cell = (x, y) => [clamp(Math.floor((x - MX0) / cs), 0, W_ - 1), clamp(Math.floor((y - MY0) / cs), 0, H_ - 1)];
  const free = ([i, j]) => { if (!B[j * W_ + i]) return j * W_ + i; for (let rr_ = 1; rr_ < 4; rr_++) for (let dj = -rr_; dj <= rr_; dj++) for (let di = -rr_; di <= rr_; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < W_ && jj < H_ && !B[jj * W_ + ii]) return jj * W_ + ii; } return -1; };
  const s0 = free(cell(ax, ay)), s1 = free(cell(bx, by)); if (s0 < 0 || s1 < 0) return [[bx, by]];
  // A* on the grid (8 directions, no corner cutting)
  const gx = s1 % W_, gy = (s1 / W_) | 0, G = new Float32Array(W_ * H_).fill(1e9), from = new Int32Array(W_ * H_).fill(-1), shut = new Uint8Array(W_ * H_);
  const heap = [], push = (n, f) => { heap.push([f, n]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r_ = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r_ < heap.length && heap[r_][0] < heap[m][0]) m = r_; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top[1]; };
  const hh = n => { const dx = Math.abs(n % W_ - gx), dy = Math.abs(((n / W_) | 0) - gy); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
  G[s0] = 0; push(s0, hh(s0)); let it = 0, found = false;
  while (heap.length && it++ < 14000) {
    const n = pop(); if (shut[n]) continue; shut[n] = 1; if (n === s1) { found = true; break; }
    const i = n % W_, j = (n / W_) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= W_ || jj >= H_) continue;
      const m = jj * W_ + ii; if (B[m] || shut[m]) continue; if (di && dj && (B[j * W_ + ii] || B[jj * W_ + i])) continue;
      const ng = G[n] + (di && dj ? 1.414 : 1); if (ng < G[m]) { G[m] = ng; from[m] = n; push(m, ng + hh(m)); }
    }
  }
  if (!found) return [[bx, by]];
  const pts = []; for (let n = s1; n >= 0 && n !== s0; n = from[n]) pts.push(N.alt.get(n) || [MX0 + (n % W_ + 0.5) * cs, MY0 + (((n / W_) | 0) + 0.5) * cs]);
  pts.reverse(); pts.push([bx, by]);
  // pull the string: skip corners we can see past
  const out = []; let cx = ax, cy = ay, k = 0;
  while (k < pts.length) { let far = k; for (let q = pts.length - 1; q > k; q--) if (clearLine(cx, cy, pts[q][0], pts[q][1], r)) { far = q; break; } out.push(pts[far]); [cx, cy] = pts[far]; k = far + 1; }
  return out;
}
// move a unit toward a target the way a person would: around walls, through gates
function walkTo(u, tx, ty, sp, dt, r = 14) {
  if (!u.np || Math.abs(u.npx - tx) + Math.abs(u.npy - ty) > 60 || (u.npT = (u.npT || 0) - dt) <= 0 || u.npK !== NAV.key) { u.np = navPath(u.x, u.y, tx, ty, r); u.npx = tx; u.npy = ty; u.npT = 1.2 + Math.random() * 0.6; u.npK = NAV.key; }
  else if (u.np.length) u.np[u.np.length - 1] = [tx, ty];
  let p = u.np[0]; while (p && u.np.length > 1 && Math.hypot(p[0] - u.x, p[1] - u.y) < 12) { u.np.shift(); p = u.np[0]; }
  if (!p) return null;
  const dx = p[0] - u.x, dy = p[1] - u.y, d = Math.hypot(dx, dy); if (d < 6) return null;
  const k = Math.min(1, sp * dt / d); u.x += dx * k; u.y += dy * k;
  collideWalls(u, r, false);
  return Math.atan2(dy, dx);
}
function segHitsRect(ax, ay, bx, by, R, m) {
  const x0 = R.x - m, x1 = R.x + R.w + m, y0 = R.y - m, y1 = R.y + R.h + m, dx = bx - ax, dy = by - ay;
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p; if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}
// a zombie shoved by the horde must never end up on the far side of a standing wall or gate
function noTunnel(z) {
  if (z.lx == null) return;
  const hit = R => !(z.lx > R.x - 2 && z.lx < R.x + R.w + 2 && z.ly > R.y - 2 && z.ly < R.y + R.h + 2) && segHitsRect(z.lx, z.ly, z.x, z.y, R, 0);
  for (const q of SECTIONS) if (g.walls.has(q.id) && secLive(q) && hit(q)) { z.x = z.lx; z.y = z.ly; return; }
  for (const gid in g.gates) if (gateUp(gid) && hit(GATES[gid])) { z.x = z.lx; z.y = z.ly; return; }
}
function collideWalls(p, r, isZombie) {
  for (const q of SECTIONS) if (g.walls.has(q.id) && secLive(q) && (isZombie || !q.door)) { const bx = p.x, by = p.y; pushOut(p, r, q); if (isZombie && q.fwd && (bx !== p.x || by !== p.y)) p.bump = { wall: q.id }; }
  if (isZombie) for (const gid in g.gates) if (gateUp(gid)) { const bx = p.x, by = p.y; pushOut(p, r, GATES[gid]); if (GATES[gid].fwd && (bx !== p.x || by !== p.y)) p.bump = { gate: gid }; }
  p.x = clamp(p.x, MX0 - 80, MX1 + 80); p.y = clamp(p.y, MY0 - 80, MY1 - 20);
}

// ---------- game state ----------
let g = null, state = 'menu';
function newGame() {
  g = {
    time: 0, coins: 0, shown: 0, bump: 0, wave: 0, toSpawn: 0, spawnT: 2, waveKills: 0, waveTotal: 0, breakT: 2.5, bossLeft: 0,
    hero: { x: 900, y: 1880, ang: -1.57, cd: 0, hp: 100, max: 100, dead: false, respawnT: 0, gun: 0, walk: 0, hitT: 0 },
    hq: { hp: 250, max: 250, hitT: 0 }, gates: {}, electric: false, routes: ['N'], sideOrder: ['N', ...shuffle(['W', 'E'])], ents: ['eN'], hot: ['eN'], hotEdges: new Set(), openEdges: new Set(), entT: {}, routeT: {}, walls: new Set(), wallPop: {}, wallHp: {}, wallLvl: 1, wallLost: new Set(), expanded: false, b2: false, edgeOn: new Set(), done: new Set(), table: false, squadLvl: 0, squadT: 0, shelter: {}, shelterPop: {}, areas: new Set(['home']), region: save.region || 1, map: save.map == null ? ((save.region || 1) - 1) % 4 : save.map,
    zombies: [], soldiers: [], structs: [], coins_: [], arcs: [], tracers: [], bolts: [], missiles: [], globs: [], obs: [], carry: null, infect: [], nestsFound: 0, won: false, bombs: [], plane: null, strikes: 0, strikeT: 0, fx: [], decals: [], corpses: [], texts: [],
    step: 0, paid: {}, payT: 0, banner: null, shake: 0, cam: { x: 0, y: 0 }, joy: null, keys: {}, built: 0, over: false,
  };
  g.perks = g.region > 1 ? Object.assign({}, save.perks || {}) : {};
  if (g.region > 1) { g.shelter = Object.assign({}, save.shelter || {}); g.coins = 150 + 100 * (g.region - 1); g.hero.max = g.hero.hp = Math.round(100 * (1 + 0.5 * perk('hero'))); g.hq.max = g.hq.hp = g.hq.max + 300 * perk('hq'); }
  g.lay = g.map; applyMap(g.lay); resetBase(); Object.assign(g.hero, mpo(900, 1880)); randomRoads(); resetScenery(); buildBackground();
  if (g.region > 1) g.banner = { text: theme().name, t: 0, col: '#ffd24a', sub: 'REGION ' + g.region + ' · ' + theme().mutText };
  else if (g.map) g.banner = { text: theme().name, t: 0, col: '#ffd24a', sub: theme().mutText };
  g.hotEdges = liveEdges(g.hot); g.openEdges = liveEdges(g.ents);
  snapCam();
}

// the compound shrinks back to its first size for a new game
function resetBase() {
  for (let i = SECTIONS.length - 1; i >= 0; i--) if (SECTIONS[i].ob) { delete SEC[SECTIONS[i].id]; SECTIONS.splice(i, 1); }
  for (const k in GATES) if (GATES[k].ob) delete GATES[k];
  C.y1 = BASE_Y1; SEC.wB1.y = SEC.wB2.y = BASE_Y1 - 30; placeSections();
}
function expandBase() {
  g.expanded = true; C.y1 = EXP_Y1; SEC.wB1.y = SEC.wB2.y = EXP_Y1 - 30; placeSections();
  for (const id of ['wB1', 'wB2']) if (g.walls.has(id)) g.wallPop[id] = 0;
  buildBackground(); g.shake = 0.3;
  for (let i = 0; i < 24; i++) g.fx.push({ k: 'dust', x: rand(C.x0, C.x1), y: rand(BASE_Y1, EXP_Y1), t: 0, life: 0.9 });
  g.banner = { text: 'BASE EXPANDED!', t: 0, col: '#7dff6a', sub: 'BUILD THE NEW WALLS' };
}
// ---------- nests and infection ----------
// the map opens up area by area: each new area lifts out of the fog with its own nest and room for a base
const AREAS = [
  { id: 'home', name: 'HOME CAMP', x0: 250, x1: 1550, y0: 1250, y1: MY1, wave: 0, nests: 0 },
  { id: 'west', name: 'WEST FIELDS', x0: MX0, x1: 250, y0: 700, y1: MY1, wave: 3, nests: 1, site: { x: -750, y: 1900, dir: [-1, 0], cost: 500 } },
  { id: 'east', name: 'EAST RIDGE', x0: 1550, x1: MX1, y0: 700, y1: MY1, wave: 5, nests: 1, site: { x: 2550, y: 1900, dir: [1, 0], cost: 700 } },
  { id: 'north', name: 'NORTH WOODS', x0: MX0, x1: MX1, y0: -1000, y1: 1250, wave: 7, nests: 2, site: { x: 250, y: 50, dir: [0, -1], cost: 900 } },
  { id: 'far', name: 'FAR NORTH', x0: MX0, x1: MX1, y0: MY0, y1: -1000, wave: 10, nests: 3 },
];
// ---------- full bases: each of three areas has a site where you can found a second home base ----------
const BASE_W = 640, BASE_H = 480;
const SITES = AREAS.filter(a => a.site).map(a => Object.assign({ area: a }, a.site));
const baseOf = a => g.obs.find(o => o.home && o.area === a.id);
const baseHQ = o => g.structs.find(s => s.kind === 'bhq' && s.ob === o.id);
const liveBases = () => g.obs.filter(o => o.home && baseHQ(o) && !baseHQ(o).broken);
function foundBase(a) {
  const st = a.site, o = Object.assign(obBox(st.x, st.y, BASE_W, BASE_H), { id: 'h' + a.id, n: a.name, home: true, area: a.id, lvl: 1, posts: [], postPads: [], squad: false, on: true });
  g.obs.push(o); obGeometry(o);
  for (const q of SECTIONS) if (q.ob === o.id) raiseWall(q.id);
  for (const k of 'NSWE') g.gates[o.id + k] = obGate(o);
  o.anchor = [clamp(st.x, C.x0 + 30, C.x1 - 30), clamp(st.y, C.y0, C.y1)]; o.end = [st.x, st.y];
  addStruct({ kind: 'bhq', ob: o.id, x: st.x, y: st.y + 10, base: 600, hp: 900 * (1 + 0.3 * ((g.region || 1) - 1)), max: 900 * (1 + 0.3 * ((g.region || 1) - 1)), pop: 0 });
  const { x0, y0, x1, y1 } = o, P = (k, kind, type, x, y, cost, name) => ({ id: o.id + k, kind, type, x, y, cost, name, ob: o.id });
  o.pads = [
    P('t1', 'tower', 'mg', x0 + 90, y0 + 95, 180, 'Machine Gun'), P('t2', 'tower', 'mg', x1 - 90, y0 + 95, 180, 'Machine Gun'),
    P('sq', 'fsquad', null, x0 + 110, y1 - 70, 220, 'Base Squad'),
    P('t3', 'tower', 'cannon', x0 + 90, y1 - 160, 240, 'Cannon'), P('t4', 'tower', 'cannon', x1 - 90, y1 - 160, 240, 'Cannon'),
    P('t5', 'tower', 'laser', x1 - 110, y1 - 70, 300, 'Laser Tower'),
  ];
  clearScenery(o);
  g.banner = { text: a.name + ' BASE!', t: 0, col: '#7dff6a', sub: 'A NEW HOME BASE · BUILD ITS GUNS · ZOMBIES WILL COME FOR ITS HQ' };
  for (let i = 0; i < 30; i++) g.fx.push({ k: 'dust', x: rand(o.x0, o.x1), y: rand(o.y0, o.y1), t: 0, life: 0.9 });
  sfx('build'); buzz(50); g.shake = Math.max(g.shake, 0.3);
  return o;
}
function baseFallen(s) {
  towerBroken(s); boom(s.x + 40, s.y - 30, 160);
  const o = obOf(s.ob); g.banner = { text: '⚠ ' + o.n + ' BASE HQ DESTROYED ⚠', t: 0, col: '#ff5050', sub: 'REBUILD IT ON ITS PAD' };
  for (const z of g.zombies) if (z.goal === o) z.goal = null;
}
// some of every wave goes for each home base, coming in from the far side of its area
function baseRaid(o, n) {
  const st = SITES.find(q => q.area.id === o.area);
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0;
    for (let t = 0; t < 12; t++) {
      const d = rand(900, 1200), side = rand(-500, 500);
      x = clamp(st.x + st.dir[0] * d + st.dir[1] * side, MX0 + 60, MX1 - 60); y = clamp(st.y + st.dir[1] * d + st.dir[0] * side, MY0 + 80, MY1 - 60);
      if (!nearBases(x, y, 450) && !(x > C.x0 - 600 && x < C.x1 + 600 && y > C.y0 - 600 && y < EXP_Y1 + 600)) break;
    }
    if (nearBases(x, y, 300)) continue;
    const z = spawnZombie(pickType(), { x, y }); z.goal = o;
  }
}
const areaAt = (x, y) => AREAS.find(a => x >= a.x0 && x < a.x1 && y >= a.y0 && y < a.y1) || AREAS[AREAS.length - 1];
const openAt = (x, y) => g.areas.has(areaAt(x, y).id);
const boxOpen = b => openAt(b.x0, b.y0) && openAt(b.x1, b.y0) && openAt(b.x0, b.y1) && openAt(b.x1, b.y1);
// the wave an area opens at: null while West Fields still waits for the basics
// areas open one after the other: first a hint on the radio, a wave later the LT asks, and you decide
const nextArea = () => AREAS.find(a => !g.areas.has(a.id)) || null;
const areaAsked = a => !!(g.areaQ && g.areaQ.id === a.id && g.areaQ.said);
const areaHint = a => { const n = nextArea(); if (!n || n.id !== a.id) return 'Opens after ' + AREAS[Math.max(1, AREAS.findIndex(q => q.id === a.id)) - 1].name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()); const p = AREAS[AREAS.findIndex(q => q.id === a.id) - 1]; return areaAsked(a) ? 'Walk up to it to open it' : !basicsDone() ? 'Take back your base first' : isSafe(p.id) ? 'Opens soon' : p.id === 'home' ? 'Save the people nearby first' : 'Make ' + p.name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) + ' safe first'; };
const AREA_HINT = {
  west: 'Smoke to the west, Commander. Somebody\'s still out there.',
  east: 'I keep seeing lights up on the east ridge. Good lookout spot.',
  north: 'Radio call from the woods. It was our lost squad... then nothing.',
  far: 'Wind\'s from the far north, Commander. It stinks of nests.',
};
const areaNice = a => a.name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
const ALT_HINT = { west: 'Tracks to the west, Commander. Somebody\'s still out there.', east: 'I can see a light in the east at night. That\'s no zombie.', north: 'Voices on the radio from the north. Then it went quiet.', far: 'The wind stinks of nests up there, Commander. That\'s where they come from.' };
const AREA_ASK = {
  west: 'We can push out to West Fields. There\'s room for a second base, and one nest guarding it. Are we ready?',
  east: 'I\'d like men on East Ridge. There\'s room for a base, and one nest. Are we ready?',
  north: 'We could go and look for that squad in the North Woods. Two nests, and room for a base. Are we ready?',
  far: 'The Far North is all that\'s left. Three nests and nothing else. Are we ready?',
};
function radio(text, who) { g.radio = { text, t: 0, who: who || (g.lt ? LT_ : PI_) }; sfx('pay'); }
// ---------- the mission in every area: save the people hiding there, then hold it with a base or clear its nest. Then it is safe and you move on ----------
const FOLK_LOOK = [['#c8563c', '#3a2418'], ['#3f78b8', '#1a1a1e'], ['#d8a83a', '#6a4424'], ['#5a9a5a', '#8a8a8a'], ['#8a5aa8', '#2a1a12'], ['#d8d2c4', '#b06a2a']];
const FOLK_SAID = { home: 'You found them! Get them inside, Commander.', west: 'The farmers are alive. They\'re coming home.', east: 'Those lights on the ridge? It was them. Bring them in.', north: 'It\'s the lost squad\'s families, Commander. Every one of them.', far: 'That\'s the last of them. Nobody\'s left behind.' };
function addFolk(a, n) {
  for (let i = 0; i < 400; i++) {
    const near = a.id === 'home' ? [HQ.x, HQ.y, 520, 820] : a.site ? [a.site.x, a.site.y, 420, 900] : null, w = rand(0, 6.283), d = near ? rand(near[2], near[3]) : 0;
    const x = near ? near[0] + Math.cos(w) * d : rand(a.x0 + 200, a.x1 - 200), y = near ? near[1] + Math.sin(w) * d : rand(a.y0 + 250, a.y1 - 200);
    if (areaAt(x, y) !== a || !crateOk(x, y) || distToPath(x, y) < 100 || (a.site && Math.abs(x - a.site.x) < BASE_W / 2 + 90 && Math.abs(y - a.site.y) < BASE_H / 2 + 110) || (g.crates || []).some(c => Math.hypot(c.x - x, c.y - y) < 200)) continue;
    clearScenery({ x0: x - 60, x1: x + 60, y0: y - 50, y1: y + 20 });
    (g.folk = g.folk || []).push({ id: a.id, x, y, st: 'wait', t: 0, men: Array.from({ length: n }, (_, k) => ({ x: x + (k - (n - 1) / 2) * 44, y: y + (k % 2) * 16 + 14, walk: 0, ang: 0, look: Math.floor(Math.random() * FOLK_LOOK.length) })) });
    return true;
  }
  return false;
}
const folkIn = id => (g.folk || []).filter(f => f.id === id);
const folkLost = id => folkIn(id).some(f => f.st === 'wait');
const isSafe = id => !!(g.safe && g.safe[id]);
const held = a => a.id === 'home' ? basicsDone() : (a.site && !!baseOf(a)) || ((g.nestGot || {})[a.id] || 0) >= a.nests;
// what is left to do in the area you are working on
function mission() {
  const a = AREAS.filter(q => g.areas.has(q.id) && !isSafe(q.id)).pop(); if (!a) return null;
  const nm = a.name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  if (a.id === 'home') return !basicsDone() ? null : folkLost('home') ? 'Mission: save the people nearby 🆘' : null;
  const n = (g.nestGot || {})[a.id] || 0, hold = a.site ? 'build a base or clear ' + (a.nests > 1 ? a.nests + ' nests ' + n + '/' + a.nests : 'the nest') : 'clear ' + a.nests + ' nests ' + n + '/' + a.nests;
  return nm + ': ' + [folkLost(a.id) ? 'save the people 🆘' : '', held(a) ? '' : hold].filter(Boolean).join(' · ');
}
function updateFolk(dt) {
  if (!g.safe) { g.safe = {}; if (g.wave > 1) for (const a of AREAS) if (g.areas.has(a.id) && (a.id !== 'home' || basicsDone())) g.safe[a.id] = g.wave; }   // older saves: what is open already counts
  if (!g.folkHome && g.wave >= 2 && !isSafe('home') && !g.inWave) { g.folkHome = 1; if (addFolk(AREAS[0], 3)) radio(g.lt ? 'People, Commander! Hiding near the base. Follow the green marker.' : 'I can see people hiding near the base. Follow the green marker.'); }
  const who = [g.hero.dead ? null : g.hero, g.lt && g.lt.hp > 0 ? g.lt : null].filter(Boolean);
  for (const f of g.folk || []) {
    if (f.st === 'wait') { const near = who.some(u => Math.hypot(u.x - f.x, u.y - f.y) < 95); f.t = near ? f.t + dt : Math.max(0, f.t - dt); if (f.t > 1.5) { f.st = 'walk'; f.t = 0; radio(mapNo() && f.id !== 'home' ? 'We found them, Commander. We\'re bringing them home.' : FOLK_SAID[f.id]); g.texts.push({ x: f.x, y: f.y - 90, text: 'Thank you!', t: 0 }); } continue; }
    f.t += dt;
    for (const m of f.men) { if (m.in) continue; const mv = walkTo(m, HQ.x + 20, HQ.y + 60, 165, dt, 10); if (mv != null) { m.ang = mv; m.walk += dt * 9; }
      if (Math.hypot(m.x - HQ.x, m.y - HQ.y - 40) < 120 || f.t > 75) { m.in = true; g.saved = (g.saved || 0) + 1; g.coins += 25; if (g.squadLvl) addSup(2, HQ.x, HQ.y); g.texts.push({ x: HQ.x + rand(-40, 40), y: HQ.y - 110, text: '👥 Saved! +25', t: 0 }); sfx('coin'); } }
    if (f.men.every(m => m.in)) f.done = true;
  }
  if (g.folk) for (const f of g.folk) if (f.done) f.st = 'in';
  if (g.folk && g.folk.some(f => f.st === 'in')) g.folk = g.folk.filter(f => f.st !== 'in');
  // the area is safe
  if (g.banner || (!isSafe('home') && !g.folkHome)) return;
  for (const a of AREAS) if (g.areas.has(a.id) && !isSafe(a.id) && held(a) && !folkLost(a.id)) {
    g.safe[a.id] = g.wave; g.banner = { text: '✔ ' + a.name + ' IS SAFE', t: 0, col: '#7dff6a', sub: nextArea() ? 'PEOPLE CAN LIVE HERE AGAIN · NEXT AREA SOON' : 'NOW FINISH THE NESTS AND THE KING' }; sfx('build'); buzz(40); return;
  }
}
function drawCivil(m, wave) {
  const [shirt, hair] = FOLK_LOOK[m.look % FOLK_LOOK.length], mv = wave ? 0 : Math.sin(m.walk * 1.6), b = wave ? Math.sin(g.time * 3 + m.look) * 1 : Math.abs(mv) * -2, f = Math.cos(m.ang) < 0 ? -1 : 1;
  ctx.save(); ctx.translate(m.x, m.y); ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(0, 0, 13, 5, 0, 0, 6.283); ctx.fill(); ctx.scale(f, 1); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const limb = (x0, y0, x1, y1, w, c) => { ctx.strokeStyle = '#1c1612'; ctx.lineWidth = w + 3; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
  limb(-4, -16, -4 + mv * 7, -2, 5, '#3c4656'); limb(4, -16, 4 - mv * 7, -2, 5, '#465268');
  limb(-7, -30 + b, -11 - mv * 5, -18 + b, 4, '#e0b088');
  ctx.fillStyle = shirt; ctx.strokeStyle = '#1c1612'; ctx.lineWidth = 2; rr(ctx, -9, -35 + b, 18, 21, 6); ctx.fill(); ctx.stroke();
  if (wave) limb(7, -31 + b, 14 + Math.sin(g.time * 9 + m.look) * 4, -47 + b, 4, '#e0b088'); else limb(7, -30 + b, 11 + mv * 5, -18 + b, 4, '#e0b088');
  ctx.fillStyle = '#e8b890'; ctx.beginPath(); ctx.arc(0, -42 + b, 8.5, 0, 6.283); ctx.fill(); ctx.stroke();
  ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -44 + b, 8.6, 3.3, 6.2); ctx.fill(); ctx.fillStyle = '#1c1612'; ctx.beginPath(); ctx.arc(3, -41 + b, 1.2, 0, 6.283); ctx.arc(-2, -41 + b, 1.2, 0, 6.283); ctx.fill();
  ctx.restore();
}
function folkItems(items) {
  for (const f of g.folk || []) {
    if (f.st === 'wait') items.push({ y: f.y - 30, d: () => { drawRubble(f.x - 70, f.y - 46, 140, 30); ctx.save(); ctx.translate(f.x + 78, f.y - 8); ctx.fillStyle = '#4a3020'; ctx.fillRect(-12, -3, 24, 6); for (const [r, c] of [[11, 'rgba(255,120,30,0.9)'], [6, 'rgba(255,220,90,0.95)']]) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(Math.sin(g.time * 9) * 1.5, -r, r * 0.7, r * (1.1 + 0.15 * Math.sin(g.time * 13)), 0, 0, 6.283); ctx.fill(); } ctx.restore(); } });
    for (const m of f.men) if (!m.in) items.push({ y: m.y, d: () => drawCivil(m, f.st === 'wait') });
  }
}
function drawFolkMarks() {
  for (const f of g.folk || []) if (f.st === 'wait') { const y = f.y - 84 - Math.sin(g.time * 3) * 4; if (f.t > 0) bar(f.x, y - 24, 70, 8, f.t / 1.5, '#7dff6a'); ctx.font = '900 18px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText('🆘 ' + f.men.length + ' people', f.x, y); ctx.fillStyle = '#9dffb0'; ctx.fillText('🆘 ' + f.men.length + ' people', f.x, y); }
}
// green arrow at the edge of the screen to the closest people
function drawFolkArrow() {
  if (g.bigMap) return; const f = (g.folk || []).filter(q => q.st === 'wait').sort((a, b) => dist(a, g.hero) - dist(b, g.hero))[0]; if (!f) return;
  const sx = (f.x - g.cam.x) * ZOOM, sy = (f.y - g.cam.y) * ZOOM; if (sx > 0 && sx < W && sy > 80 && sy < H - 40) return;
  const cx = W / 2, cy = H / 2, a = Math.atan2(sy - cy, sx - cx), k = Math.min((W / 2 - 40) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 120) / Math.abs(Math.sin(a) || 1e-6)), [ax, ay] = hudClear(cx + Math.cos(a) * k, cy + Math.sin(a) * k);
  ctx.save(); ctx.translate(ax, ay); ctx.fillStyle = '#1f8a3c'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 19, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.font = '19px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText('👥', 0, 1); ctx.rotate(a); ctx.fillStyle = '#7dff6a'; ctx.beginPath(); ctx.moveTo(33, 0); ctx.lineTo(21, -9); ctx.lineTo(21, 9); ctx.closePath(); ctx.fill(); ctx.restore();
}
function askArea(a) {
  const q = g.areaQ; q.said = true; q.ask = g.wave + 2;
  askTale(a.name, mapNo() ? 'We can push out to ' + areaNice(a) + '. ' + (a.site ? 'There\'s room for a base, and ' + (a.nests > 1 ? a.nests + ' nests.' : 'one nest.') : a.nests + ' nests and nothing else.') + ' Are we ready?' : AREA_ASK[a.id], 'Open it', () => openArea(a), () => { g.lockT = g.time + 12; radio('Understood. I\'ll ask again in two waves, or walk up to the fog.'); });
}
function openArea(a) { g.radio = null; unlockArea(a); const b = g.banner; g.banner = null; if (!mapNo()) tellStory(a.id); if (tale) tale.after = () => { g.banner = b; }; else g.banner = b; }
function updateAreas(dt) {
  if (g.radio && (g.radio.t += dt) > 8) g.radio = null;
  const a = nextArea(); if (!a || g.over || g.won || !basicsDone() || g.wave < 1) return;
  const prev = AREAS[AREAS.indexOf(a) - 1].id; if (!isSafe(prev)) return;   // first make sure the last one is safe
  let q = g.areaQ; if (!q || q.id !== a.id) q = g.areaQ = { id: a.id, from: g.safe[prev] + 1, ask: 0 };
  // only between waves, with nothing else going on
  if (g.inWave || g.toSpawn > 0 || g.bossLeft > 0 || g.banner || g.breakT < 2 || g.zombies.some(z => z.type !== 'nest' && !z.fromNest && z.hp > 0) || tale || state !== 'play' || g.carry || g.pick || g.fortMenu || g.squadMenu || g.missMenu || g.unitMenu || g.bigMap || g.heliAim || g.carAim || g.ordAim) return;
  if (!q.ask) { if (g.wave >= q.from) { q.ask = g.wave + 1; radio(mapNo() ? ALT_HINT[a.id] : AREA_HINT[a.id]); } }
  else if (g.wave >= q.ask) askArea(a);
}
function drawRadio() {
  const R = g.radio; if (!R || g.bigMap || g.fortMenu || g.missMenu) return;
  ctx.save(); ctx.globalAlpha = Math.min(1, R.t * 4, (8 - R.t) * 2); ctx.font = '700 17px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const L = []; let cur = ''; for (const w of R.text.split(' ')) { const t = cur ? cur + ' ' + w : w; if (cur && ctx.measureText(t).width > W - 74) { L.push(cur); cur = w; } else cur = t; } L.push(cur);
  const y = 200, h = 40 + L.length * 23; ctx.fillStyle = 'rgba(12,18,26,0.92)'; rr(ctx, 16, y, W - 32, h, 14); ctx.fill(); ctx.strokeStyle = '#3fd0ff'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#3fd0ff'; ctx.font = '900 15px system-ui'; ctx.fillText('📻 ' + (R.who || LT_), 34, y + 20); ctx.fillStyle = '#fff'; ctx.font = '700 17px system-ui'; L.forEach((t, k) => ctx.fillText(t, 34, y + 44 + k * 23)); ctx.restore();
}
function unlockArea(a) {
  if (a.id === 'west' && !g.openW) g.openW = g.wave;
  g.lastOpen = g.wave;
  g.areas.add(a.id); g.safe = g.safe || {}; addFolk(a, a.id === 'far' ? 4 : 3); addRuins(a, 2); spawnNests(a, Math.min(a.nests, NEST_GOAL - (g.nestKills || 0) - nests().length));
  g.banner = { text: 'NEW AREA: ' + a.name, t: 0, col: '#7dff6a', sub: (a.site ? 'FOUND A NEW HOME BASE THERE' : 'BUILD A FORWARD BASE THERE') + ' · DESTROY ITS ☣ NEST' + (a.nests > 1 ? 'S' : '') };
}
// part of the map still under a locked area's fog (areas overlap a little)
const fogged = (x, y) => !openAt(x, y);
// the North Woods wrap round the tops of West Fields and East Ridge: only its own ground is fogged
const fogRects = a => a.id !== 'north' ? [a] : [Object.assign({}, a, { y1: 700 }), Object.assign({}, a, { x0: 250, x1: 1550, y0: 700 })];
const fogAreas = () => AREAS.filter(a => !g.areas.has(a.id)).flatMap(fogRects);
const nests = () => g.zombies.filter(z => z.type === 'nest' && z.hp > 0);
const infected = p => g.infect.some(n => Math.hypot(p.x - n.x, (p.y - n.y) * 1.4) < n.r);
const NEST_GOAL = 20;
function spawnNests(a, n, relax) {
  if (n <= 0) return;
  // spots off the roads inside the new area, far apart
  const cands = [];
  for (let i = 0; i < 600 && cands.length < n; i++) {
    const x = rand(a.x0 + 160, a.x1 - 160), y = rand(Math.max(MY0, a.y0) + 160, Math.min(a.y1, MY1 - 200) - 160);
    if (fogged(x, y) || distToPath(x, y) < 130 || Math.hypot(x - HQ.x, y - HQ.y) < (relax ? 900 : 700) || (relax && g.lastNest && Math.hypot(x - g.lastNest.x, y - g.lastNest.y) < 900) || nests().some(c => Math.hypot(c.x - x, c.y - y) < (relax ? 450 : 600)) || cands.some(c => Math.hypot(c.x - x, c.y - y) < 600) || SPOTS.some(q => Math.hypot(q.x - x, q.y - y) < 150) || nearBases(x, y, 650) || safeAt(x, y, 650) || (relax ? SITES.some(q => baseOf(q.area) && Math.hypot(q.x - x, q.y - y) < 750) : SITES.some(q => Math.hypot(q.x - x, q.y - y) < 750))) continue;
    cands.push({ x, y });
  }
  for (const c of cands) {
    const z = spawnZombie('nest', c); z.max = z.hp = ZT.nest.hp * hpMul(); z.spawnT = rand(3, 6);
    g.infect.push({ x: c.x, y: c.y, r: 90, tr: 90, nest: z });
  }
  g.nestsFound += cands.length;
}
const INF_MAX = 720;
// a nest left alone gets stronger: level 1 to 4 by how far its infection has spread, one more zombie each time per level
const nestLvl = n => { const f = g.infect.find(q => q.nest === n); return f ? 1 + clamp(Math.floor((f.r - 90) / 180), 0, 3) : 1; };
// the first thing of yours the infection touches
function infReach(f) {
  const on = (x, y) => Math.hypot(x - f.x, (y - f.y) * 1.4) < f.r;
  const t = g.structs.find(s => s.kind === 'tower' && !s.broken && !s.carried && on(s.x, s.y)); if (t) return { x: t.x, y: t.y, n: 'towers' };
  const w = [...(g.wires || []), ...(g.trenches || [])].find(q => on(q.x, q.y)); if (w) return { x: w.x, y: w.y, n: 'forts' };
  for (const o of [C, ...g.obs]) { const x = clamp(f.x, o.x0, o.x1), y = clamp(f.y, o.y0, o.y1); if (on(x, y)) return { x, y, n: o === C ? 'main base' : 'base' }; }
  return null;
}
function updateNests(dt) {
  const fighting = g.toSpawn > 0;
  for (const n of nests()) {
    n.spawnT -= dt;
    if (n.spawnT <= 0 && g.zombies.length < 240 && !safeAt(n.x, n.y, 200)) {
      n.spawnT = fighting ? rand(8, 11) : rand(16, 20);
      const lv = nestLvl(n), k = (fighting ? 1 + Math.floor(g.wave / 5) : 1) + lv - 1;
      // nest spawn doesn't hold the wave open, so you still get breaks between waves
      const hb = baseOf(areaAt(n.x, n.y)); 
      for (let i = 0; i < k; i++) { const z = spawnZombie(pickType(), { x: n.x + rand(-60, 60), y: n.y + rand(20, 60) }, true); z.fromNest = true; if (hb && liveBases().includes(hb) && Math.random() < 0.6) z.goal = hb; }
      g.fx.push({ k: 'acid', x: n.x, y: n.y + 20, t: 0, life: 0.6 });
    }
  }
  for (const f of g.infect) {
    if (f.nest.hp > 0) {
      // creeps outwards all the time, unless you are fighting it: kills on it and damage to the nest push it back
      f.tr = f.tr || f.r; f.calm = Math.max(0, (f.calm || 0) - dt);
      if (!f.calm) f.tr = Math.min(INF_MAX, f.tr + (70 + g.wave * 3) / 70 * (mut() === 'toxic' ? 1.3 : 1) * dt);
      const d = f.tr - f.r; f.r += Math.sign(d) * Math.min(Math.abs(d), dt * 30);
      const lv = nestLvl(f.nest); if (lv > (f.lv || lv)) g.texts.push({ x: f.x, y: f.y - 150, text: '☣ Nest grew: level ' + lv, t: -1 }); f.lv = lv;
      if (!f.warned && (f.chk = (f.chk || 0) - dt) <= 0) { f.chk = 1; const h = infReach(f); if (h) { f.warned = true; g.texts.push({ x: h.x, y: h.y - 90, text: '☣ Infection has reached us!', t: -1.5 }); if (ltOn()) radio('The infection has reached our ' + h.n + '. Destroy that nest or it keeps spreading.', 'lt'); } }
    } else {
      // nest gone: the ground heals slowly from the outside in, about half a minute to a minute
      if (!f.die) { f.die = Math.max(60, f.r); f.dt = 0; f.life = 25 + f.die / 18; g.texts.push({ x: f.x, y: f.y - 150, text: '🌿 The infection is dying', t: -1 }); }
      f.dt += dt; f.r = f.die * Math.max(0, 1 - f.dt / f.life); if (f.r <= 0) g.texts.push({ x: f.x, y: f.y - 40, text: '🌿 Clean ground', t: 0 });
    }
  }
  g.infect = g.infect.filter(f => f.r > 0);
  // the rot: towers and wire standing on living infection slowly fall apart
  const live = p => g.infect.some(f => f.nest.hp > 0 && Math.hypot(p.x - f.x, (p.y - f.y) * 1.4) < f.r);
  for (const s of g.structs) if (s.kind === 'tower' && !s.broken && live(s)) { s.hp -= 4 * dt; if (s.hp <= 0) towerBroken(s); }
  for (const w of g.wires || []) if (live(w)) w.hp -= 2 * dt;
  if (g.nestsFound && !g.won && !nests().length && (g.nestKills || 0) >= NEST_GOAL && g.kingSpawned && !g.zombies.some(q => q.giant && q.hp > 0)) mapCleared();
}
function mapCleared() {
  g.won = true; clearRun(); g.banner = { text: 'MAP CLEARED!', t: 0, col: '#7dff6a' }; sfx('build');
  for (let i = 0; i < 20; i++) g.fx.push({ k: 'spark', x: HQ.x + rand(-200, 200), y: HQ.y - 100, vx: rand(-200, 200), vy: rand(-300, -80), t: 0, life: 1 });
  const best = Math.max(save.best || 0, g.wave); save.best = best; keepBest(); save.wins = (save.wins || 0) + 1; persist();
  setTimeout(() => { if (state !== 'play') return; state = 'won'; $('winText').textContent = storyEnd() + (g.saved ? 'You saved ' + g.saved + ' people. ' : '') + 'Region ' + g.region + ' cleared on wave ' + g.wave + '! Travel on to Region ' + (g.region + 1) + ', the ' + THEMES[(mapNo() + 1) % 4].name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) + ': a new place with tougher zombies. Your shelter upgrades come with you.'; show('win'); }, TEST ? 0 : 1600);
}
function drawInfection() {
  for (const f of g.infect) {
    const R = Math.max(f.r, f.die || 0); if (f.x + R < g.cam.x || f.x - R > g.cam.x + viewW() || f.y + R < g.cam.y || f.y - R > g.cam.y + viewHh()) continue;
    const live = f.nest.hp > 0, k = live ? 1 : clamp(f.r / f.die, 0, 1), sd = f.x * 0.013 + f.y * 0.007, r = f.r;
    // a creeping, uneven edge
    const edge = a => r * (0.93 + 0.05 * Math.sin(a * 5 + sd) + 0.035 * Math.sin(a * 9 - sd * 2 + (live ? g.time * 0.7 : 0)));
    const blob = m => { ctx.beginPath(); for (let i = 0; i <= 56; i++) { const a = i / 56 * 6.2832, e = edge(a) * m; ctx.lineTo(f.x + Math.cos(a) * e, f.y + Math.sin(a) * e / 1.4); } ctx.closePath(); };
    ctx.save();
    // healing ground: grass and flowers come back where the purple has been
    if (!live) for (let i = 0; i < 26; i++) {
      const a = i * 2.4 + sd, q = f.die * Math.sqrt((i + 0.5) / 26) * 0.95; if (q < r) continue;
      const gw = clamp((q - r) / 40, 0, 1) * clamp(k * 5, 0, 1), x = f.x + Math.cos(a) * q, y = f.y + Math.sin(a) * q / 1.4;
      ctx.globalAlpha = gw; ctx.strokeStyle = '#8fdc5a'; ctx.lineWidth = 2.5; ctx.beginPath(); for (const v of [-6, 0, 6]) { ctx.moveTo(x + v * 0.4, y); ctx.lineTo(x + v, y - 11 * gw); } ctx.stroke();
      if (i % 3 === 0) { ctx.fillStyle = i % 2 ? '#ffe46a' : '#ffffff'; ctx.beginPath(); ctx.arc(x, y - 13 * gw, 3, 0, 6.283); ctx.fill(); }
    }
    ctx.globalAlpha = live ? 1 : 0.35 + 0.65 * k;
    const c = live ? ['92,14,130', '128,28,168'] : ['62,48,66', '84,70,84'], gr = ctx.createRadialGradient(f.x, f.y, r * 0.15, f.x, f.y, Math.max(1, r));
    gr.addColorStop(0, 'rgba(' + c[0] + ',0.68)'); gr.addColorStop(1, 'rgba(' + c[1] + ',0.42)'); ctx.fillStyle = gr; blob(1); ctx.fill();
    // veins running out from the nest
    ctx.strokeStyle = live ? 'rgba(190,90,240,' + (0.38 + 0.14 * Math.sin(g.time * 2.5)) + ')' : 'rgba(60,50,60,0.5)'; ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) { const a0 = i * 0.698 + sd, len = edge(a0) * (0.72 + 0.22 * Math.sin(i * 3 + sd)); ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(f.x, f.y); for (let j = 1; j <= 6; j++) { const a = a0 + Math.sin(j * 1.7 + i + sd) * 0.12, e = len * j / 6; ctx.lineTo(f.x + Math.cos(a) * e, f.y + Math.sin(a) * e / 1.4); } ctx.stroke(); }
    // pods: more of them the further it spreads
    for (let i = 0; i < Math.min(22, Math.floor(r / 30)); i++) {
      const a = i * 2.4 + sd * 3, q = r * (0.3 + 0.58 * ((i * 0.618 + sd) % 1 + 1) % 0.58 + 0.02), x = f.x + Math.cos(a) * q, y = f.y + Math.sin(a) * q / 1.4, z = 5 + i % 3 * 2.5;
      ctx.fillStyle = live ? '#5b2a63' : '#4c444c'; ctx.beginPath(); ctx.ellipse(x, y, z * 1.5, z, 0, 0, 6.283); ctx.fill();
      if (live) { ctx.fillStyle = 'rgba(190,255,60,' + (0.55 + 0.4 * Math.sin(g.time * 3 + i)) + ')'; ctx.beginPath(); ctx.arc(x, y - 2, z * 0.55, 0, 6.283); ctx.fill(); }
    }
    ctx.lineWidth = live ? 4 : 2; ctx.strokeStyle = live ? 'rgba(196,107,255,' + (0.5 + 0.25 * Math.sin(g.time * 3)) + ')' : 'rgba(150,190,110,0.6)'; blob(1); ctx.stroke();
    if (live && !f.calm) { const q = (g.time * 0.35 + sd) % 1; if (q > 0) { ctx.globalAlpha = 1 - q; ctx.lineWidth = 3; blob(0.7 + 0.3 * q); ctx.stroke(); } }   // a wave rolling outwards while it grows
    ctx.restore();
  }
}
function drawNest(z) {
  const nf = g.infect.find(f => f.nest === z), p = (1 + Math.sin(g.time * 3 + z.x) * 0.05) * (1 + 0.4 * clamp(((nf ? nf.r : 90) - 90) / 500, 0, 1)), hit = z.hitT > 0;   // the nest swells as its infection spreads
  ctx.save(); ctx.translate(z.x, z.y);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(0, 4, 72, 26, 0, 0, 6.283); ctx.fill();
  ctx.scale(p, p);
  // a heaving mound of flesh with glowing pustules
  ctx.fillStyle = hit ? '#e0b0ff' : '#5b2a63'; ctx.beginPath(); ctx.ellipse(0, -30, 64, 44, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = hit ? '#f0d0ff' : '#7a3a82'; ctx.beginPath(); ctx.ellipse(-8, -44, 44, 28, 0, 0, 6.283); ctx.fill();
  for (let i = 0; i < 7; i++) { const a = i * 0.9 + 0.4, r = 6 + (i % 3) * 3; ctx.fillStyle = 'rgba(190,255,60,' + (0.6 + 0.4 * Math.sin(g.time * 4 + i)) + ')'; ctx.beginPath(); ctx.arc(Math.cos(a) * 40, -34 + Math.sin(a) * 20, r, 0, 6.283); ctx.fill(); }
  ctx.fillStyle = '#1a0a1c'; ctx.beginPath(); ctx.ellipse(0, -20, 20, 10, 0, 0, 6.283); ctx.fill();
  ctx.restore();
  bar(z.x, z.y - 100, 110, 9, z.hp / z.max, '#c46bff');
  { const lv = nestLvl(z); ctx.font = '900 14px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; const t = '☣ LEVEL ' + lv; ctx.strokeText(t, z.x, z.y - 108); ctx.fillStyle = lv > 2 ? '#ff7a6a' : '#e6c4ff'; ctx.fillText(t, z.x, z.y - 108); }
}
// ---------- waves ----------
// once a wave: say whether each infection grew or was pushed back
function infectionTurn() {
  for (const f of g.infect) {
    if (f.nest.hp <= 0) continue;
    const d = f.r - (f.r0 == null ? f.r : f.r0); f.r0 = f.r;
    if (Math.abs(d) > 8) g.texts.push({ x: f.x, y: f.y - 130, text: d < 0 ? '☣ Pushed back ▼' : '☣ Spreading ▲', t: 0 });
  }
}
function startWave() {
  if (g.wave > 0) infectionTurn();
  refreshNet();
  if (g.wave > 0) saveRun();
  g.wave++;
  // the horde grows with the waves and with your base: every 5th wave is a massive one
  const big = g.wave % 5 === 0 && g.wave >= 10;
  let n = g.wave === 1 ? 12 : 12 + g.wave * 6 + Math.floor(g.done.size * 1.5) + (g.expanded ? g.wave * 5 : 0);
  if (big) n = Math.round(n * (g.wave <= 10 ? 1.35 : 1.6));
  n = Math.round(n * (1 + 0.2 * rk()) * (mut() === 'swarm' ? 1.15 : 1));   // later regions send bigger hordes
  if (g.saved && g.wave > 1) g.coins += 3 * g.saved;   // the people you saved work for the base
  const farmV = roomOn('farm') && g.wave > 1 ? (20 + g.wave * 6) * roomLvl('farm') : 0; g.coins += farmV;
  g.toSpawn = n; g.waveTotal = n + (g.wave % 5 === 0 ? 1 : 0); g.waveKills = 0; g.spawnT = 1.2; g.sumDue = true; g.wavePick = 0;
  g.raids = liveBases().map(o => ({ o, n: 4 + g.wave * 2, t: rand(4, 10) })); g.waveTotal += g.raids.reduce((a, r) => a + r.n, 0);
  g.bossLeft = g.wave % 5 === 0 ? 1 : 0;
  // night attacks: every third wave from wave 6, the horde comes in the dark
  g.nightWave = isNightWave(g.wave) ? g.wave : 0;
  // weather: from wave 3, sometimes a storm rolls in for the whole wave (which kind depends on the region)
  g.wx = g.wave >= 3 && Math.random() < 0.35 ? { k: ['storm', 'sand', 'snow', 'toxic'][mapNo()], t: 0, bolt: 3 } : null;
  g.banner = { text: (g.nightWave ? (fullMoon(g.wave) ? '🌕' : '🌙') + ' NIGHT ATTACK · ' : '') + (big ? 'MASSIVE HORDE!' : 'WAVE ' + g.wave), t: 0, col: big ? '#ff5050' : g.nightWave ? '#9fc4ff' : '#ffffff', sub: g.wx ? WX_NAME[g.wx.k] : farmV ? 'HYDRO FARM +' + farmV + ' COINS' : g.nightWave ? (fullMoon(g.wave) ? 'FULL MOON · THEY RUN FASTER' : 'ONLY WHAT YOUR LIGHTS SHOW CAN BE SHOT') : undefined };
  // a new side of the base comes under attack at waves 3 and 5 (which side is random each game)
  const side = g.wave === 3 ? g.sideOrder[1] : g.wave === 5 ? g.sideOrder[2] : null;
  let fresh = null;
  if (side && !g.routes.includes(side)) {
    g.routes.push(side); g.routeT[side] = g.time;
    // make sure the new side gets an entrance that leads to it
    const c = ENTRANCES.filter(e => !g.ents.includes(e) && EDGES.some(x => x.a === e) && reaches(e, [side]));
    if (c.length) { fresh = c[Math.floor(Math.random() * c.length)]; g.ents.push(fresh); }
    g.banner = { text: '⚠ ' + ROUTE_NAME[side] + ' GATE UNDER ATTACK ⚠', t: 0, col: '#ff7a3a' };
  } else if (g.wave >= 2 && g.wave % 2 === 0) {
    // every other wave the horde finds another way in
    const c = ENTRANCES.filter(e => !g.ents.includes(e) && reaches(e, g.routes));
    if (c.length) { fresh = c[Math.floor(Math.random() * c.length)]; g.ents.push(fresh); }
  }
  squadWave(); supplyTurn();
  if (fresh) g.entT[fresh] = g.time;
  if (g.wave >= 4 && g.wave % 4 === 0 && shiftRoads()) g.banner = { text: '⚠ THE ROADS HAVE CHANGED ⚠', t: 0, col: '#ff7a3a' };
  // pick this wave's entrances at random: more of them as the waves grow
  const k = g.wave === 1 ? 1 : Math.min(g.ents.length, g.wave < 4 ? 1 + (Math.random() < 0.5) : g.wave < 8 ? 2 : 2 + (Math.random() < 0.5));
  g.hot = (g.nextHot ? g.nextHot.concat(g.ents.filter(e => !g.nextHot.includes(e))) : shuffle(g.ents.slice())).filter(e => e !== fresh).slice(0, fresh ? k - 1 : k);
  g.nextHot = null;
  if (fresh) g.hot.unshift(fresh);
  g.hotEdges = liveEdges(g.hot); g.openEdges = liveEdges(g.ents); g.hotT = g.time;
  if (!g.banner.sub) g.banner.sub = 'FROM ' + g.hot.map(e => ENT_NAME[e]).join(' + ');
  sfx('wave');
}
const hpMul = () => (1 + 0.2 * (g.wave - 1) + 0.012 * (g.wave - 1) * (g.wave - 1)) * (1 + 0.3 * ((g.region || 1) - 1)) * (mut() === 'frost' ? 1.2 : 1);
function pickType() {
  const w = g.wave + 2 * rk(), r = Math.random(), m = mut();   // tough zombies turn up sooner in later regions
  if (m === 'sand' && g.wave >= 2 && Math.random() < 0.22) return 'runner';
  if (m === 'toxic' && g.wave >= 3 && Math.random() < 0.12) return Math.random() < 0.5 ? 'exploder' : 'spitter';
  if (w >= 4 && r < Math.min(0.14, 0.03 * (w - 3))) return 'brute';
  if (w >= 6 && r < 0.07) return 'exploder';
  if (w >= 5 && r < 0.17) return 'spitter';
  if (w >= 4 && r < Math.min(0.24, 0.12 + 0.03 * (w - 4))) return 'wrecker';
  if (w >= 3 && r < 0.3) return 'runner';
  return 'walker';
}
// nothing may appear inside (or right against) the main base, a forward or home base, a corridor or the helipad
const safeAt = (x, y, m) => (x > C.x0 - m && x < C.x1 + m && y > C.y0 - m && y < C.y1 + m) || nearBases(x, y, m) || false;
const SPAWN_GAP = 450;   // no zombie may appear closer than this to any base, corridor or the main base
// ...or in front of you: not on screen, and not beside your forts, soldiers, the LT or Stone
const SPAWN_OWN = 420;
function spawnOk(x, y, own) {
  if (safeAt(x, y, SPAWN_GAP)) return false;
  if (x > g.cam.x - 70 && x < g.cam.x + viewW() + 70 && y > g.cam.y - 40 && y < g.cam.y + viewHh() + 110) return false;
  return !own.some(u => Math.abs(u.x - x) < SPAWN_OWN && Math.abs(u.y - y) < SPAWN_OWN && Math.hypot(u.x - x, u.y - y) < SPAWN_OWN);
}
const spawnOwn = () => [g.hero, g.lt, ...g.soldiers, ...fortNodes(), ...g.structs.filter(s => s.kind === 'tower' && !s.carried)].filter(u => u && !(u.hp <= 0));
// a wave zombie whose spot isn't clear starts further back along its own road, at the map edge if need be
function backUp(z) {
  const own = spawnOwn(); if (spawnOk(z.x, z.y, own)) return;
  const P = z.path; let i = z.wp, x = z.x, y = z.y;
  while (i > 0) {
    const [px, py] = P[i - 1], d = Math.hypot(px - x, py - y);
    if (d < 60) { i--; if (i <= 0) break; x = P[i][0]; y = P[i][1]; if (spawnOk(x, y, own)) break; continue; }
    x += (px - x) / d * 60; y += (py - y) / d * 60; if (spawnOk(x, y, own)) break;
  }
  if (i > 0) { z.wp = i; z.x = x + rand(-26, 26); z.y = y + rand(-18, 18); }
  else { const [ax, ay] = P[0], [bx, by] = P[1], L = Math.hypot(bx - ax, by - ay) || 1, k = rand(0, 90); z.wp = 1; z.x = ax - (bx - ax) / L * k + rand(-26, 26); z.y = ay - (by - ay) / L * k + rand(-18, 18); }
}
// a raid on a base with a bad spot: the nearest clear place, or the far end of a road
function spawnClear(z) {
  const own = spawnOwn(); if (spawnOk(z.x, z.y, own)) return;
  for (let r = 80; r < 1600; r += 60) for (let i = 0; i < 16; i++) {
    const a = i * 0.3927 + r * 0.01, x = z.x + Math.cos(a) * r, y = z.y + Math.sin(a) * r;
    if (x < MX0 + 60 || x > MX1 - 60 || y < MY0 + 80 || y > MY1 - 60 || !openAt(x, y) || !spawnOk(x, y, own)) continue;
    z.x = x; z.y = y; return;
  }
  const e = ['eN', 'eNW', 'eNE', 'eW', 'eE', 'eSW', 'eSE'].map(k => NODES[k]).sort((a, b) => Math.hypot(b[0] - g.hero.x, b[1] - g.hero.y) - Math.hypot(a[0] - g.hero.x, a[1] - g.hero.y))[0]; z.x = e[0]; z.y = e[1];
}
function spawnZombie(type, at, nest) {
  const d = ZT[type], m = type === 'boss' ? 1 + 0.5 * (g.wave / 5 - 1) : hpMul();
  // each zombie comes in at one of this wave's entrances and picks its own way through the forks
  const ent = at ? 'eN' : g.hot[Math.floor(Math.random() * g.hot.length)], path = randomPath(ent), P = path.pts;
  const si = type === 'boss' ? 1 : g.wave <= 1 ? Math.max(2, P.length - 3 + Math.floor(Math.random() * 2)) : 1 + Math.floor(Math.random() * Math.min(2, P.length - 2)), k = si === 1 && type !== 'boss' && g.wave > 1 ? rand(0.72, 1) : si === 1 ? 0.75 : Math.random();
  const sx = P[si - 1][0] + (P[si][0] - P[si - 1][0]) * k, sy = P[si - 1][1] + (P[si][1] - P[si - 1][1]) * k;
  const z = { type, x: at ? at.x : sx + rand(-30, 30), y: at ? at.y : sy + rand(-20, 20), wp: at ? 99 : si, road: path.gate, path: P, off: rand(-42, 42),
    hp: d.hp * m, max: d.hp * m, sp: d.sp * rand(0.9, 1.1) * (1 + 0.05 * rk()), w: d.w, dmg: d.dmg, r: d.w * 0.32, ang: 1.57, walk: rand(0, 4), hitT: 0, atkT: 0, slow: 0 };
  if (type !== 'nest' && !nest) at ? spawnClear(z) : backUp(z);   // nest zombies always climb out of their nest
  g.zombies.push(z);
  return z;
}
// ---------- day and night: a clock that runs with the waves. Every third wave from wave 6 is fought in the dark ----------
const isNightWave = w => w >= 6 && w % 3 === 0;
const fullMoon = w => isNightWave(w) && (w / 3) % 2 === 1;     // every other night: brighter, but they run faster
// the time of day this wave should have reached, in hours since the first morning (24 = one full day)
function clockGoal() {
  const w = g.wave, p = g.inWave ? clamp((g.waveKills || 0) / Math.max(1, g.waveTotal || 1), 0, 1) : 1; if (w === 0) return 7;
  if (w < 6) return Math.min(7 + (w - 1 + p) * 2.3, 18.5) + (w === 5 && !g.inWave ? 2 : 0);
  const day = Math.floor(w / 3) - 2, k = w % 3, h = k === 0 ? 20.5 + 8 * p + (g.inWave ? 0 : 1.3) : k === 1 ? 30 + 6.5 * p : 36.5 + 6 * p + (g.inWave ? 0 : 2);
  return h + 24 * day;
}
const hourOf = t => ((t % 24) + 24) % 24;
const DARK_AT = [[0, 1], [4, 1], [5.2, 0.72], [6.2, 0.3], [7.6, 0], [16.8, 0], [18.5, 0.24], [19.6, 0.62], [20.6, 1], [24, 1]];
function ramp(T, h) { for (let i = 1; i < T.length; i++) if (h <= T[i][0]) { const [a, x] = T[i - 1], [b, y] = T[i]; return x + (y - x) * (h - a) / (b - a || 1); } return T[T.length - 1][1]; }
function updateDay(dt) {
  const goal = clockGoal(); if (g.clock == null || Math.abs(goal - g.clock) > 20) g.clock = goal;
  const was = g.night; if (goal > g.clock) g.clock = Math.min(goal, g.clock + Math.max(0.12, (goal - g.clock) / 5) * dt);
  const h = hourOf(g.clock), moon = fullMoon(g.wave) || (!g.inWave && fullMoon(g.wave + 1)); g.dark = ramp(DARK_AT, h) * (moon ? 0.74 : 0.88);
  g.night = g.dark > 0.55;
  if (g.night && !was && h > 12) { if (!g.inWave && !g.banner) g.banner = { text: moon ? '🌕 FULL MOON' : '🌙 NIGHT FALLS', t: 0, col: '#9fc4ff', sub: moon ? 'EASIER TO SEE · BUT THEY RUN FASTER' : 'ONLY WHAT YOUR LIGHTS SHOW CAN BE SHOT' }; if (g.lt && ltOn()) radio(moon ? 'Full moon tonight. We can see them, and they can smell us.' : 'Sun\'s gone, Commander. Lights on, eyes open.', 'lt'); }
  if (!g.night && was && h < 12 && g.wave >= 6) { const c = 40 + 8 * g.wave; g.coins += c; for (const s of g.soldiers) if (s.hp > 0) s.hp = s.max; if (!g.banner) g.banner = { text: '🌅 SUNRISE', t: 0, col: '#ffd27a', sub: 'YOU HELD THROUGH THE NIGHT · +' + c + ' COINS · SOLDIERS HEALED' }; }
}
const nightRush = () => g.night && g.inWave ? (fullMoon(g.wave) ? 1.18 : 1.08) : 1;
// the clock next to the wave counter: the sun or moon on its way across the sky, and how long until night
function drawClock() {
  if (g.clock == null || g.bigMap) return; const h = hourOf(g.clock), day = h >= 5.5 && h < 19.5, k = day ? (h - 5.5) / 14 : ((h - 19.5 + 24) % 24) / 10, x = 252, y = 35, r = 21, mix = clamp((g.dark || 0) / 0.8, 0, 1), dusk = clamp(1 - Math.abs(mix - 0.4) / 0.4, 0, 1), C3 = (a, b) => a.map((v, i) => Math.round(v + (b[i] - v) * mix)), top = C3([92, 178, 240], [10, 16, 44]), low = C3([190, 228, 250], [34, 44, 88]).map((v, i) => Math.round(v + ([255, 140, 70][i] - v) * dusk * 0.8));
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); const gr = ctx.createLinearGradient(0, y - r, 0, y + r); gr.addColorStop(0, 'rgb(' + top + ')'); gr.addColorStop(1, 'rgb(' + low + ')'); ctx.fillStyle = gr; ctx.fill(); ctx.save(); ctx.clip();
  if (mix > 0.5) { ctx.fillStyle = '#fff'; for (const [a, b] of [[-11, -9], [9, -13], [2, -3], [-5, 3], [13, 0]]) ctx.fillRect(x + a, y + b, 1.8, 1.8); }
  const a = Math.PI * (1 - clamp(k, 0, 1)), sx = x + Math.cos(a) * 14, sy = y + 8 - Math.sin(a) * 17;
  if (day) { ctx.fillStyle = 'rgba(255,220,90,0.35)'; ctx.beginPath(); ctx.arc(sx, sy, 10, 0, 6.283); ctx.fill(); ctx.fillStyle = '#ffd83a'; ctx.beginPath(); ctx.arc(sx, sy, 6.5, 0, 6.283); ctx.fill(); }
  else { ctx.fillStyle = '#eef2ff'; ctx.beginPath(); ctx.arc(sx, sy, 6.5, 0, 6.283); ctx.fill(); if (!fullMoon(g.wave)) { ctx.fillStyle = 'rgb(' + top + ')'; ctx.beginPath(); ctx.arc(sx + 3.5, sy - 1.5, 5.8, 0, 6.283); ctx.fill(); } }
  ctx.fillStyle = mix > 0.6 ? '#141c14' : '#3f6a34'; ctx.fillRect(x - r, y + 12, 2 * r, 12); ctx.restore();
  ctx.strokeStyle = 'rgba(10,14,20,0.85)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke();
  let n = 0; if (g.wave && !(isNightWave(g.wave) && g.inWave)) for (n = 1; n < 9 && !isNightWave(g.wave + n); n++);
  const t = isNightWave(g.wave) && g.inWave ? 'NIGHT' : n === 1 ? 'Night next' : n ? 'Night in ' + n : ''; if (t) { ctx.font = '800 12px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(t, x + 10, y + 31); ctx.fillStyle = n === 1 || t === 'NIGHT' ? '#9fc4ff' : '#fff'; ctx.fillText(t, x + 10, y + 31); }
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function updateWaves(dt) {
  g.inWave = !(g.wave === 0 || (g.toSpawn === 0 && g.bossLeft === 0 && !(g.raids || []).some(r => r.n > 0) && !g.zombies.some(z => z.type !== 'nest' && !z.fromNest)));
  updateDay(dt);
  if (g.wave === 0 || (g.toSpawn === 0 && g.bossLeft === 0 && !(g.raids || []).some(r => r.n > 0) && !g.zombies.some(z => z.type !== 'nest' && !z.fromNest))) {
    g.breakT -= dt;
    if (g.sumDue && g.wave && !g.banner) { g.sumDue = false; g.banner = { text: 'WAVE ' + g.wave + ' CLEARED', t: 0, col: '#7dff6a', sub: '💀 ' + g.waveKills + ' killed' + (g.wavePick ? '   ·   ' + g.wavePick + ' coins picked up' : '') }; }
    if (g.breakT <= 0) { startWave(); g.breakT = (g.openW ? 10 : 5) + (roomLvl('radar') >= 3 ? 8 : 0); }
    return;
  }
  g.spawnT -= dt;
  for (const r of g.raids || []) if (r.n > 0 && (r.t -= dt) <= 0 && g.zombies.length < 240) { const k = Math.min(r.n, Math.round(rand(3, 5 + g.wave * 0.5))); baseRaid(r.o, k); r.n -= k; r.t = rand(3, 5); }
  if (g.toSpawn > 0 && g.spawnT <= 0 && g.zombies.length < 240) {
    // hordes: a pack, then a short pause
    const pack = Math.min(g.toSpawn, Math.round(rand(4, 6 + g.wave * 0.8) * (1 + g.done.size / 35) * (g.wave % 5 === 0 && g.wave >= 10 ? 1.5 : 1)));
    for (let i = 0; i < pack; i++) spawnZombie(pickType());
    g.toSpawn -= pack;
    g.spawnT = rand(2.2, 3.6) * (g.wave < 3 ? 1.3 : 1);
  }
  if (g.toSpawn === 0 && g.bossLeft > 0 && g.spawnT <= 0) {
    g.bossLeft = 0; spawnZombie('boss');
    g.banner = { text: '💀 BOSS INCOMING 💀', t: 0, col: '#ff4040' }; sfx('wave');
  }
}

// ---------- zombies ----------
function hurtZombie(z, dmg, from) {
  if (z.hp <= 0) return;
  if (z.type === 'nest') { const f = g.infect.find(q => q.nest === z); if (f) { f.calm = 5; f.tr = Math.max(70, (f.tr || f.r) - 180 * dmg / z.max); } }
  if (z.type !== 'nest' && g.infect.length && infected(z)) dmg *= 0.7;   // the purple ground protects them
  dmg *= (1 + 0.15 * perk('fire')) * (from && from === g.hero ? 1 + 0.4 * perk('hero') : 1);
  z.hp -= dmg; z.hitT = 0.08;
  if (from) { const a = Math.atan2(z.y - from.y, z.x - from.x), k = z.type === 'nest' ? 0 : z.type === 'boss' ? 0.3 : z.type === 'brute' ? 1 : 3; z.x += Math.cos(a) * k; z.y += Math.sin(a) * k; }
  if (z.hp <= 0) killZombie(z);
}
// a destroyed nest grows back in a new spot (an open area, away from your bases) until 20 are down in this region
function nestDown(z) {
  if (g.squadLvl) addSup(6, z.x, z.y);
  { const id = areaAt(z.x, z.y).id; g.nestGot = g.nestGot || {}; g.nestGot[id] = (g.nestGot[id] || 0) + 1; }
  g.nestKills = (g.nestKills || 0) + 1; g.lastNest = { x: z.x, y: z.y };
  if (g.nestKills >= NEST_GOAL && !g.kingSpawned) spawnKing(z.x, z.y);
  if (g.nestKills + nests().length >= NEST_GOAL) return;
  const open = AREAS.filter(a => g.areas.has(a.id)), before = nests().length;
  for (let t = 0; t < 6 && nests().length === before; t++) spawnNests(open[Math.floor(Math.random() * open.length)], 1, true);
}
function killZombie(z) {
  z.hp = 0; g.waveKills++;
  if (z.type !== 'nest') for (const f of g.infect) if (f.nest.hp > 0 && Math.hypot(z.x - f.x, (z.y - f.y) * 1.4) < f.r + 60) { f.calm = 4; f.tr = Math.max(70, (f.tr || f.r) - 3); }
  if (z.type === 'exploder') {
    boom(z.x, z.y, z.blown ? 190 : 140); sfx('boom'); g.shake = Math.max(g.shake, 0.2);
    // shot before it got there: the blast chews through the horde around it instead
    if (!z.blown) for (const o of g.zombies) if (o !== z && o.hp > 0 && Math.hypot(o.x - z.x, o.y - z.y) < 100) hurtZombie(o, 12 + g.wave * 2);
  }
  const d = ZT[z.type], val = 1 + Math.floor(g.wave / 4);
  dropCoins(z.x, z.y, Math.round(d.coins * (1 + 0.3 * perk('bounty')) + (Math.random() < (d.coins * 0.3 * perk('bounty')) % 1 ? 1 : 0)), val);
  g.fx.push({ k: 'blood', x: z.x, y: z.y - z.w * 0.3, t: 0, life: 0.35, sz: z.w * 1.5, flip: Math.random() < 0.5 });
  g.corpses.push({ type: z.type, x: z.x, y: z.y, w: z.w, ang: z.ang, t: 0 });
  if (g.corpses.length > 40) g.corpses.shift();
  g.decals.push({ x: z.x + rand(-8, 8), y: z.y + rand(-4, 6), s: z.w / 46 * rand(0.5, 0.8), a: rand(0, 6.28), im: Math.random() < 0.5 ? 'splat' : 'splat2' });
  if (g.decals.length > 70) g.decals.shift();
  sfx('die');
  if (z.type === 'nest') nestDown(z);
  if (z.type === 'nest') { boom(z.x, z.y, 260); boom(z.x + 50, z.y - 30, 180); g.shake = 0.6; g.banner = { text: '☣ NEST DESTROYED ' + g.nestKills + '/' + NEST_GOAL + ' ☣', t: 0, col: '#c46bff', sub: g.nestKills >= NEST_GOAL ? (nests().length ? nests().length + ' LEFT TO FINISH THE REGION' : '') : 'A NEW NEST IS GROWING SOMEWHERE ELSE' }; }
  if (z.type === 'boss') { boom(z.x, z.y, 200); g.shake = 0.5; g.banner = { text: 'BOSS DOWN!', t: 0, col: '#ffd34d' }; }
}
function dropCoins(x, y, n, val) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.283), sp = rand(40, 130);
    g.coins_.push({ x, y, z: 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, vz: rand(160, 260), val, t: 0, fly: false });
  }
  if (g.coins_.length > 260) { // merge the oldest so the floor never gets too busy
    const old = g.coins_.shift(); g.coins_[0].val += old.val;
  }
}
function heroTargetable() { return !g.hero.dead; }
function updateZombies(dt) {
  const h = g.hero, zs = g.zombies;
  for (const z of zs) {
    if (z.hp <= 0) continue;
    z.hitT -= dt; z.atkT -= dt; z.wall = null;
    if (z.type === 'nest') continue;
    if (z.stun > 0) { z.stun -= dt; continue; }
    const bump = z.bump; z.bump = null;
    // who is close enough to bite?
    let prey = null, pd = 115;
    const sameSide = p => inside(p) === inside(z);
    if (heroTargetable() && sameSide(h)) { const d = dist(z, h); if (d < pd) { prey = h; pd = d; } }
    for (const s of g.soldiers) if (s.hp > 0 && sameSide(s)) { const d = dist(z, s); if (d < pd) { prey = s; pd = d; } }
    let tx, ty, attack = null;
    // wreckers (and the big ones) leave the road to smash your towers
    const reach = z.type === 'wrecker' ? 320 : z.type === 'brute' || z.type === 'boss' ? 140 : 0;
    if (!prey && reach) {
      let bd = reach;
      for (const s of g.structs) if ((s.kind === 'tower' || s.kind === 'post') && !s.broken && inside(s) === inside(z)) { const d = dist(z, s); if (d < bd) { bd = d; prey = s; } }
      if (prey) pd = bd;
    }
    if (prey && (prey.kind === 'tower' || prey.kind === 'post')) {
      tx = prey.x; ty = prey.y + 8;
      if (pd < z.r + 34) attack = prey;
    } else if (prey) {
      tx = prey.x; ty = prey.y;
      if (pd < z.r + 16) attack = prey;
    } else if (z.goal && (z.goalS = baseHQ(z.goal)) && !z.goalS.broken) {
      const s = z.goalS; tx = s.x + z.off * 0.5; ty = s.y + 12;
      if (Math.hypot(s.x - z.x, s.y - z.y) < 70 + z.r) attack = s;
    } else if (z.wp < z.path.length) {
      const P = z.path; tx = P[z.wp][0] + z.off; ty = P[z.wp][1];
      if (Math.hypot(tx - z.x, ty - z.y) < 30) z.wp++;
    } else if (!inside(z) && pickRoute(z)) {
      const [rx, ry] = z.route[0]; tx = rx + z.off * 0.3; ty = ry;
      if (Math.hypot(tx - z.x, ty - z.y) < 24) z.route.shift();
    } else if (!inside(z) && (z.wall = nearWall(z)) && (!(z.gate = nearGate(z)) || z.wallD < z.gateD)) {
      // smash a wall section
      const q = SEC[z.wall]; z.gate = null;
      if (q.side === 'top') { tx = clamp(z.x, q.x + 12, q.x + q.w - 12); ty = q.y - 2; }
      else if (q.side === 'bottom') { tx = clamp(z.x, q.x + 12, q.x + q.w - 12); ty = q.y + q.h + 2; }
      else { tx = q.side === 'left' ? q.x - 2 : q.x + q.w + 2; ty = clamp(z.y, q.y + 12, q.y + q.h - 12); }
      const nx = clamp(z.x, q.x, q.x + q.w), ny = clamp(z.y, q.y, q.y + q.h);
      if (Math.hypot(z.x - nx, z.y - ny) < z.r + 10) attack = g.wallHp[z.wall];
    } else if (!inside(z) && (z.gate = nearGate(z))) {
      z.wall = null;
      const G = GATES[z.gate];
      if (G.horiz) { tx = clamp(z.x, G.x + 12, G.x + G.w - 12); ty = G.y - 2; } else { tx = G.x + (G.out[0] < G.x ? -2 : G.w + 2); ty = clamp(z.y, G.y + 12, G.y + G.h - 12); }
      const nx = clamp(z.x, G.x, G.x + G.w), ny = clamp(z.y, G.y, G.y + G.h);
      if (Math.hypot(z.x - nx, z.y - ny) < z.r + 10) attack = g.gates[z.gate];
    } else {
      tx = HQ.x + z.off * 0.6; ty = HQ.y - 30;
      if (Math.hypot(HQ.x - z.x, HQ.y - 20 - z.y) < 62 + z.r) attack = g.hq;
    }
    // spitters stop short of the wall and lob acid at it
    if (z.type === 'spitter' && !attack && !inside(z) && (z.wall || z.gate) && Math.hypot(tx - z.x, ty - z.y) < 190) {
      z.ang = Math.atan2(ty - z.y, tx - z.x);
      if (z.atkT <= 0) { z.atkT = 1.7; g.globs.push({ x0: z.x, y0: z.y - 40, tx, ty, t: 0, dur: 0.7, wall: z.wall, gate: z.gate, dmg: 14 + g.wave * 1.5 }); }
      z.slow -= dt; continue;
    }
    // walked into the forward base's wall or gate: smash through it
    if (!attack && bump && !(prey && prey.kind)) {
      if (bump.gate && gateUp(bump.gate)) { z.gate = bump.gate; attack = g.gates[bump.gate]; }
      else if (bump.wall && g.wallHp[bump.wall]) { z.wall = bump.wall; z.gate = null; attack = g.wallHp[bump.wall]; }
    }
    if (attack && z.type === 'exploder') { explode(z, attack); continue; }
    if (attack) {
      z.ang = attack.x != null ? Math.atan2(attack.y - z.y, attack.x - z.x) : z.wall ? Math.atan2(SEC[z.wall].y + 15 - z.y, SEC[z.wall].x + SEC[z.wall].w / 2 - z.x) : z.gate ? Math.atan2(GATES[z.gate].y + 15 - z.y, GATES[z.gate].x + 15 - z.x) : z.ang;
      if (z.atkT <= 0) {
        z.atkT = 0.6;
        const dmg = z.dmg * 0.6 * soften(attack, z.wall, z.gate);
        if (attack === h) { h.hp -= dmg; h.hitT = 0.15; if (h.hp <= 0) heroDown(); }
        else if (z.gate && attack === g.gates[z.gate]) { attack.hp -= dmg; attack.hitT = 0.12; spikes(z); if (attack.hp <= 0) gateBroken(z.gate); }
        else if (z.wall && attack === g.wallHp[z.wall]) { attack.hp -= dmg; attack.hitT = 0.12; spikes(z); if (attack.hp <= 0) wallBroken(z.wall); }
        else if (attack.kind === 'tower' || attack.kind === 'post') { attack.hp -= dmg; attack.hitT = 0.12; sfx('hit'); if (attack.hp <= 0) towerBroken(attack); }
        else if (attack.kind === 'bhq') { attack.hp -= dmg * 0.3; attack.hitT = 0.15; sfx('hit'); if (attack.hp <= 0) baseFallen(attack); }
        else if (attack === g.hq) { g.hq.hp -= dmg * 0.3; g.hq.hitT = 0.15; sfx('hit'); g.shake = Math.max(g.shake, 0.12); if (g.hq.hp <= 0) gameOver(); }
        else { attack.hp -= dmg; if (attack.hp <= 0) { attack.hp = 0; attack.respawnT = 7; } }
        z.walk += 1;
      }
    } else {
      const dx = tx - z.x, dy = ty - z.y, d = Math.hypot(dx, dy) || 1, sp = z.sp * (z.slow > 0 ? 0.5 : 1) * (g.infect.length && infected(z) ? 1.4 : 1) * (wx('snow') ? 0.8 : 1) * nightRush();
      z.x += dx / d * sp * dt; z.y += dy / d * sp * dt;
      z.ang = Math.atan2(dy, dx); z.walk += sp * dt / 14;
    }
    z.slow -= dt;
  }
  // keep them apart so the horde piles up
  for (let i = 0; i < zs.length; i++) {
    const a = zs[i];
    for (let j = i + 1; j < zs.length; j++) {
      const b = zs[j], dx = b.x - a.x, dy = b.y - a.y, m = a.r + b.r;
      if (Math.abs(dx) > m || Math.abs(dy) > m) continue;
      const d = Math.hypot(dx, dy);
      if (d < m && d > 0.01) {
        const push = (m - d) * 0.5, nx = dx / d, ny = dy / d;
        const wa = a.type === 'nest' ? 0 : a.type === 'boss' ? 0.1 : 1, wb = b.type === 'nest' ? 0 : b.type === 'boss' ? 0.1 : 1;
        a.x -= nx * push * wa; a.y -= ny * push * wa; b.x += nx * push * wb; b.y += ny * push * wb;
      }
    }
  }
  for (const z of zs) if (z.type !== 'nest') { noTunnel(z); collideWalls(z, z.r, true); z.lx = z.x; z.ly = z.y; }
  g.zombies = zs.filter(z => z.hp > 0);
}
// a zombie at the end of the road looks for a hole in the wall or an open gate,
// walking round the corners of the base if it has to
function segHitsBase(ax, ay, bx, by) {
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - (C.x0 + 4)], [dx, (C.x1 - 4) - ax], [-dy, ay - (C.y0 + 4)], [dy, (C.y1 - 4) - ay]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
function routeVia(x, y, out) {
  if (!segHitsBase(x, y, out[0], out[1])) return [];
  let best = null, bl = 1e9;
  for (const c of CORNERS) if (!segHitsBase(x, y, c[0], c[1]) && !segHitsBase(c[0], c[1], out[0], out[1])) { const L = Math.hypot(c[0] - x, c[1] - y) + Math.hypot(out[0] - c[0], out[1] - c[1]); if (L < bl) { bl = L; best = [c]; } }
  if (best) return best;
  for (let i = 0; i < 4; i++) for (const j of [(i + 1) % 4, (i + 3) % 4]) {
    const a = CORNERS[i], b = CORNERS[j];
    if (segHitsBase(x, y, a[0], a[1]) || segHitsBase(b[0], b[1], out[0], out[1])) continue;
    const L = Math.hypot(a[0] - x, a[1] - y) + Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(out[0] - b[0], out[1] - b[1]);
    if (L < bl) { bl = L; best = [a, b]; }
  }
  return best || [];
}
function routeOpen(id) { return id[0] === 'g' ? !gateUp(id[1]) && !linkOpen(id[1]) : !g.walls.has(id); }
function pickRoute(z) {
  if (z.route && z.route.length && routeOpen(z.routeId)) return true;
  let best = null, bl = 1e9;
  const opts = SECTIONS.filter(q => !q.fwd && !g.walls.has(q.id) && secLive(q)).map(q => [q.id, q.out, q.inn]);
  for (const gid of MAIN_GATES) if (!gateUp(gid) && !linkOpen(gid)) opts.push(['g' + gid, GATES[gid].out, GATES[gid].inn]);
  for (const [id, out, inn] of opts) {
    const r = [...routeVia(z.x, z.y, out), out, inn];
    let L = 0, px = z.x, py = z.y;
    for (const [x, y] of r) { L += Math.hypot(x - px, y - py); px = x; py = y; }
    L += rand(0, 60);
    if (L < bl) { bl = L; best = [id, r]; }
  }
  if (!best) { z.route = null; return false; }
  z.routeId = best[0]; z.route = best[1].map(q => q.slice());
  return true;
}
// every way in is closed: go and smash the nearest gate
function nearGate(z) {
  let best = null, bd = 1e9;
  for (const gid in g.gates) if (gateUp(gid) && !GATES[gid].fwd) { const G = GATES[gid], raw = Math.hypot(G.out[0] - z.x, G.out[1] - z.y), d = raw + (gid === z.road ? -150 : 0); if (d < bd) { bd = d; best = gid; z.gateD = raw; } }
  if (!best) z.gateD = 1e9; return best;
}
// some of the horde goes for the wall next to the gate instead
function nearWall(z) {
  if (z.pick == null) z.pick = rand(-130, 170);
  let best = null, bd = 1e9;
  for (const q of SECTIONS) if (!q.fwd && g.walls.has(q.id) && secLive(q) && g.wallHp[q.id]) { const d = Math.hypot(q.out[0] - z.x, q.out[1] - z.y) + z.pick; if (d < bd) { bd = d; best = q.id; } }
  z.wallD = bd; return best;
}
function wallBroken(id) {
  const q = SEC[id]; g.walls.delete(id); g.wallLost.add(id); delete g.wallHp[id]; if (g.brace) delete g.brace[id];
  boom(q.x + q.w / 2, q.y + q.h / 2, 110); g.shake = 0.3; sfx('boom'); buzz(50);
  g.banner = { text: 'WALL BREACHED!', t: 0, col: '#ff5050' };
}
// spiked walls hurt whoever is hitting them
function spikes(z) { if (g.wallLvl >= 3) { hurtZombie(z, 2 + g.wave * 0.35); if (Math.random() < 0.3) g.fx.push({ k: 'spark', x: z.x, y: z.y - 20, vx: rand(-80, 80), vy: rand(-160, -60), t: 0, life: 0.4 }); } }
function towerBroken(s) {
  s.broken = true; s.hp = 0; boom(s.x, s.y - 40, 100); g.shake = 0.25; sfx('boom'); buzz(40);
  g.texts.push({ x: s.x, y: s.y - 130, text: 'Tower destroyed!', t: 0 });
}
function gateBroken(gid) {
  const G = GATES[gid]; g.gates[gid].hp = 0; boom(G.x + G.w / 2, G.y + G.h / 2, 120); g.shake = 0.35; sfx('boom'); buzz(60);
  g.banner = { text: ROUTE_NAME[gid] + ' GATE IS DOWN!', t: 0, col: '#ff5050' };
}
function heroDown() {
  const h = g.hero; h.dead = true; h.hp = 0; h.respawnT = 3; sfx('lose'); buzz(80);
}

// ---------- shooting ----------
// sniper: the biggest threat in range; mortar: the zombie with the most others around it (not too close to home)
function toughest(p, range) { let best = null, bv = 0; for (const z of g.zombies) { if (z.hp <= 0 || z.type === 'nest' || (g.night && !z.lit)) continue; if (Math.hypot(z.x - p.x, z.y - p.y) > range) continue; const v = z.hp * (z.giant ? 3 : 1) + (z.type === 'exploder' ? 400 : 0); if (v > bv) { bv = v; best = z; } } return best; }
function crowd(p, range) {
  if ((p.scanT = (p.scanT || 0) - 1) > 0 && p.lastC && p.lastC.hp > 0) return p.lastC; p.scanT = 10;
  const zs = g.zombies.filter(z => z.hp > 0 && z.type !== 'nest' && (!g.night || z.lit) && Math.hypot(z.x - p.x, z.y - p.y) < range && Math.hypot(z.x - p.x, z.y - p.y) > 200);
  let best = null, bn = 0; for (let i = 0; i < zs.length; i += Math.max(1, Math.floor(zs.length / 30))) { const z = zs[i]; let n = 0; for (const o of zs) if (Math.abs(o.x - z.x) < 110 && Math.abs(o.y - z.y) < 110) n++; if (n > bn) { bn = n; best = z; } }
  return p.lastC = best;
}
function nearestZombie(p, range, filter) {
  let best = null, bd = range;
  const dark = g.night && !p.noLight;
  for (const z of g.zombies) { if (z.hp <= 0 || (dark && !z.lit) || (filter && !filter(z))) continue; const d = Math.hypot(z.x - p.x, z.y - p.y); if (d < bd) { bd = d; best = z; } }
  return best;
}
function shoot(from, mx, my, z, dmg, col) {
  if (from && !from.kind) from.shotT = g.time;
  g.tracers.push({ x0: mx, y0: my, x1: z.x + rand(-5, 5), y1: z.y - z.w * 0.55 + rand(-5, 5), t: 0, col });
  g.fx.push({ k: 'mflash', x: mx, y: my, a: Math.atan2(z.y - z.w * 0.55 - my, z.x - mx), f: Math.floor(rand(0, 6)), sz: from && from.kind ? 64 : 40, t: 0, life: 0.06 });
  if (Math.random() < 0.35) g.fx.push({ k: 'blood', x: z.x + rand(-6, 6), y: z.y - z.w * 0.45, t: 0, life: 0.3, sz: z.w * 0.9, flip: Math.random() < 0.5 });
  hurtZombie(z, from && from.kind ? dmg * (1 + 0.2 * roomLvl('work')) * (from.ob ? OB_LVL[(obOf(from.ob) || { lvl: 1 }).lvl].dmg : 1) : dmg, from);
  sfx('shot');
}
function updateHero(dt) {
  const h = g.hero;
  if (h.dead) {
    h.respawnT -= dt;
    if (h.respawnT <= 0) { h.dead = false; h.hp = h.max; h.x = HQ.x; h.y = HQ.y + 70; }
    return;
  }
  // move
  let mx = 0, my = 0;
  if (g.joy && g.joy.on) { const dx = g.joy.x - g.joy.sx, dy = g.joy.y - g.joy.sy, d = Math.hypot(dx, dy); if (d > 6) { const k = Math.min(1, d / 50); mx = dx / d * k; my = dy / d * k; } }
  const K = g.keys;
  if (K.ArrowLeft || K.a) mx -= 1; if (K.ArrowRight || K.d) mx += 1; if (K.ArrowUp || K.w) my -= 1; if (K.ArrowDown || K.s) my += 1;
  const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  const sp = wx('snow') ? 170 : 200;
  const hx0 = h.x, hy0 = h.y; h.x += mx * sp * dt; h.y += my * sp * dt;
  if (!openAt(h.x, h.y)) {   // say why you can't go on
    const A = areaAt(h.x, h.y); if (areaAsked(A) && A === nextArea()) { if (g.time > (g.lockT || 0) && state === 'play' && !g.carry) askArea(A); }
    else if (g.time - (g.lockT || -9) > 2.5) { g.lockT = g.time; g.banner = { text: '🔒 ' + A.name + ' IS LOCKED', t: 0, col: '#ffd24a', sub: areaHint(A).toUpperCase() }; sfx('deny'); }
    if (openAt(h.x, hy0)) h.y = hy0; else if (openAt(hx0, h.y)) h.x = hx0; else { h.x = hx0; h.y = hy0; } }
  collideWalls(h, 14, false);
  const moving = ml > 0.05;
  if (moving) { h.walk += sp * Math.min(1, ml) * dt / 16; h.ang = Math.atan2(my, mx); }
  h.hitT -= dt;
  // heal inside the walls
  if (inside(h)) h.hp = Math.min(h.max, h.hp + 10 * dt);
  // shoot
  const gun = GUNS[h.gun];
  h.cd -= dt;
  const z = nearestZombie(h, gun.range);
  if (z) {
    h.ang = Math.atan2(z.y - h.y, z.x - h.x);
    if (h.cd <= 0) {
      h.cd = 1 / gun.rate;
      const mxp = h.x + Math.cos(h.ang) * 22, myp = h.y - 34 + Math.sin(h.ang) * 8;
      shoot(h, mxp, myp, z, gun.dmg, gun.col);
      if (gun.n > 1) { const z2 = nearestZombie(h, gun.range, q => q !== z) || z; shoot(h, mxp, myp + 4, z2, gun.dmg, gun.col); }
    }
  }
}
// ---------- the squad: every main-base soldier has a name, a role and a rank. The LT picks the roles; the player can overrule him ----------
const NAMES = ['Reyes', 'Okafor', 'Novak', 'Chen', 'Brooks', 'Haddad', 'Silva', 'Kowalski', 'Mensah', 'Tanaka', 'Grant', 'Petrov', 'Diaz', 'Walsh', 'Campbell', 'Singh', 'Larsen', 'Moreau'];
const ROLES = {
  rifle: { ic: '🔫', name: 'Rifleman', txt: 'The all-rounder', hp: 1, dmg: 1, run: 1 },
  medic: { ic: '💊', name: 'Medic', txt: 'Heals you and the squad, shoots less', hp: 1, dmg: 0.5, run: 1.1 },
  eng: { ic: '🔧', name: 'Engineer', txt: 'Repairs 3x faster, all the way to full', hp: 1, dmg: 0.7, run: 1 },
  heavy: { ic: '💪', name: 'Heavy', txt: 'Big gun, tough, but slow', hp: 1.8, dmg: 2, run: 0.7 },
};
const ORDERS = {
  auto: { ic: '🎖', name: 'LT decides', txt: 'He sends them where they are needed' },
  follow: { ic: '🏃', name: 'Follow me', txt: 'The squad stays at your side' },
  hold: { ic: '🧱', name: 'Hold', txt: 'Everyone stays at their post' },
  back: { ic: '⛑', name: 'Fall back', txt: 'Back to the HQ to heal fast' },
};
const RANKS = [2, 5, 9];   // waves survived for ★, ★★, ★★★
const isMain = s => !s.home.ob && !s.chief;
const card = i => { const R = g.roster || (g.roster = {}); if (!R[i]) { const used = Object.values(R).map(q => q.n), free = NAMES.filter(n => !used.includes(n)); R[i] = { n: free[Math.floor(Math.random() * free.length)] || 'Recruit', role: 'rifle', xp: 0, own: false }; } return R[i]; };
const stars = c => RANKS.filter(v => c.xp >= v).length;
const roleOf = s => isMain(s) ? ROLES[card(s.i).role] || ROLES.rifle : ROLES.rifle;
const squadMax = s => Math.round(soldierMax() * (s.chief ? 6 : isMain(s) ? roleOf(s).hp * (1 + 0.12 * stars(card(s.i))) : 1));
function refit(s) { const f = s.max ? Math.max(0, s.hp) / s.max : 1; s.max = squadMax(s); s.hp = s.max * f; }
const squadOrd = () => g.squadOrd || 'auto';
function setOrder(k) { g.squadOrd = k; for (const s of g.soldiers) s.job = null; const L = g.lt || g.hero; g.texts.push({ x: L.x, y: L.y - 95, text: ORDERS[k].ic + ' ' + ORDERS[k].name + '!', t: 0 }); sfx('pay'); }
function setRole(i, role) { const c = card(i); if (role) { c.role = role; c.own = true; } else c.own = false; const s = g.soldiers.find(q => q.i === i); if (s) refit(s); ltRoles(); sfx('build'); }
// the LT's mix for the number of soldiers he has; soldiers the player set himself are left alone but counted
function ltRoles() {
  if (!g.lt || g.squadOwn) return;
  const men = g.soldiers.filter(isMain).sort((a, b) => a.i - b.i), n = men.length;
  const want = { medic: n >= 9 ? 2 : n >= 3 ? 1 : 0, eng: n >= 10 ? 2 : n >= 4 ? 1 : 0, heavy: Math.floor(n / 4) }; want.rifle = 99;
  for (const s of men) { const c = card(s.i); if (c.own) want[c.role]--; }
  const free = men.filter(s => !card(s.i).own), todo = [];
  for (const s of free) { const c = card(s.i); if (c.role !== 'rifle' && want[c.role] > 0) want[c.role]--; else todo.push(s); }
  for (const s of todo.reverse()) { const r = ['medic', 'eng', 'heavy'].find(k => want[k] > 0) || 'rifle', c = card(s.i); if (r !== 'rifle') want[r]--; if (c.role !== r) { c.role = r; refit(s); } }
}
function squadWave() {   // a new wave starts: everyone still standing has survived one more
  if (ltOn()) g.lt.chest = Math.min(LT_CHEST, (g.lt.chest || 0) + 30 + 5 * g.wave);   // what the LT gets for the defence line each wave
  for (const s of g.soldiers) if (isMain(s) && s.hp > 0) { const c = card(s.i), a = stars(c); c.xp++; if (stars(c) > a) { refit(s); s.hp = s.max; g.texts.push({ x: s.x, y: s.y - 80, text: c.n + ' ' + '★'.repeat(stars(c)), t: 0 }); } }
}
function squadDown(s) {   // going down costs a star
  const c = card(s.i), k = stars(c); c.xp = k > 1 ? RANKS[k - 2] : 0; refit(s); if (k) g.texts.push({ x: s.x, y: s.y - 60, text: c.n + ' is down: loses a ★', t: 0 });
}
// a medic heals whoever is worst off close to him
function medicHeal(s, dt) {
  let b = null, bf = 0.98; const look = u => { if (!u || u.dead || u.hp <= 0 || u === s || Math.hypot(u.x - s.x, u.y - s.y) > 150) return; const m = u === g.lt ? ltMax() : u.max, f = u.hp / m; if (f < bf) { bf = f; b = u; b._m = m; } };
  look(g.hero); look(g.lt); for (const q of g.soldiers) look(q);
  if (!b) return; b.hp = Math.min(b._m, b.hp + 7 * dt); delete b._m;
  if (Math.random() < dt * 3) g.texts.push({ x: b.x + rand(-10, 10), y: b.y - 60, text: '+', t: 0.5 });
}
const patientFor = s => { let b = null, bf = 0.7; for (const u of [g.hero, ...g.soldiers]) if (u !== s && !u.dead && u.hp > 0 && u.hp / u.max < bf && !(u.home && u.home.ob) && nearMain(u)) { bf = u.hp / u.max; b = u; } return b; };
// Sergeant Stone guards the main base. He only leaves it when the player sends him along with the squad (g.stoneGo).
// While the LT is home he reads the attack and calls Stone and half the squad to the gate that is about to be hit.
function gateCalls(dt) {
  if ((g.callT = (g.callT || 0) - dt) > 0) return; g.callT = 0.8;
  const stone = stoneOf(), L = g.lt, home = L && L.hp > 0 && !(g.op && g.op.lead === 'lt'), hs = hotSpot();
  g.calm = !hs || hs.n < 4;
  if (squadOrd() !== 'auto' || (!home && !stone)) { g.gatePost = null; return; }
  const far = hs ? Math.hypot(Math.max(0, C.x0 - hs.x, hs.x - C.x1), Math.max(0, C.y0 - hs.y, hs.y - C.y1)) : 1e9;
  if (!hs || hs.n < 3 || far > 420) { if (g.gatePost && (g.gatePost.quiet = (g.gatePost.quiet || 0) + 1) > 5) g.gatePost = null; return; }
  let best = null, bd = 1e9; for (const k of MAIN_GATES) { const q = GATES[k]; if (!q || !q.inn) continue; const d = Math.hypot(q.inn[0] - hs.x, q.inn[1] - hs.y); if (d < bd) { bd = d; best = k; } }
  if (!best) return; if (g.gatePost && g.gatePost.k === best) { g.gatePost.quiet = 0; return; }
  g.gatePost = { k: best, x: GATES[best].inn[0], y: GATES[best].inn[1] };
  const nm = (ROUTE_NAME[best] || best).toLowerCase(), up = stone && stone.hp > 0 && !g.stoneGo;
  if (home) g.texts.push({ x: L.x, y: L.y - 95, text: '🎖 ' + (up ? 'Stone! ' : 'Squad! ') + nm + ' gate!', t: -0.6 });
  if (up) g.texts.push({ x: stone.x, y: stone.y - 105, text: home ? '★ On it!' : '★ I\'ve got the ' + nm + ' gate!', t: -1 });
}
// he goes for whatever is most dangerous to the base: anything inside first, then bosses, brutes and wreckers
function stoneThreat(s) {
  let best = null, bd = 1e9;
  for (const z of g.zombies) { if (z.hp <= 0 || z.type === 'nest' || !nearMain(z)) continue; const d = dist(s, z) - (inside(z) ? 500 : 0) - (z.type === 'boss' || z.type === 'brute' || z.type === 'wrecker' ? 260 : z.type === 'exploder' ? 160 : 0); if (d < bd) { bd = d; best = z; } }
  return best;
}
function updateSoldiers(dt) {
  gateCalls(dt);
  if ((g.roleT = (g.roleT || 0) - dt) <= 0) { g.roleT = 2; ltRoles(); }
  // the first barracks fills the first eight posts, the second barracks the rest
  // main base: the first barracks fills posts 0-7, the second barracks 8-13
  for (let i = 0; i < 14; i++) {
    if (g.soldiers.some(s => s.i === i) || (i < 8 && i >= (g.squadLvl ? 1 + 2 * g.squadLvl : 0)) || (i >= 8 && !g.b2)) continue;
    const home = i < 8 ? mpo(770, 2060) : BARRACKS2;
    g.soldiers.push({ i, home, x: home.x, y: home.y, hp: soldierMax(), max: soldierMax(), cd: rand(0, 0.5), ang: -1.57, walk: 0, respawnT: 0, skin: 'soldier' + (1 + i % 4) });
    refit(g.soldiers[g.soldiers.length - 1]);
  }
  // every forward and home base with a squad: 4 soldiers, 6 at ★★★, more when bases have merged into it
  for (const o of g.obs) {
    // every home base has its own hero: tough, hits hard, repairs fully and fast
    if (o.home && !o.heroOn && o.squad && o.pads.every(q => g.done.has(q.id))) { o.heroOn = true; g.banner = { text: '⭐ ' + o.n.split(' ')[0] + ' HERO ARRIVES ⭐', t: 0, col: '#ffd24a', sub: 'THE BASE IS FINISHED · ITS HERO AND 🚙 PATROL CAR ARE ACTIVE' }; sfx('build'); }
    if (o.home && o.heroOn && !g.soldiers.some(s => s.home.ob === o && s.chief)) { const home = { x: (o.x0 + o.x1) / 2, y: (o.y0 + o.y1) / 2, ob: o }, m = soldierMax() * 6; g.soldiers.push({ i: g.sid = (g.sid || 100) + 1, k: -1, chief: true, home, x: home.x, y: home.y + 60, hp: m, max: m, cd: 0, ang: -1.57, walk: 0, respawnT: 0, skin: 'hero' }); }
    const n = squadSize(o);
    for (let k = 0; k < n; k++) {
      if (g.soldiers.some(s => s.home.ob === o && s.k === k)) continue;
      const home = { x: (o.x0 + o.x1) / 2, y: (o.y0 + o.y1) / 2, ob: o }, i = g.sid = (g.sid || 100) + 1;
      g.soldiers.push({ i, k, home, x: home.x, y: home.y, hp: soldierMax(), max: soldierMax(), cd: rand(0, 0.5), ang: -1.57, walk: 0, respawnT: 0, skin: 'soldier' + (1 + k % 4) });
    }
  }
  const stoneUp = g.soldiers.some(s => s.i === STONE_ID && s.hp > 0);
  const net = links().length > 0;
  for (const z of g.zombies) { const np = net && z.hp > 0 && netPoint(z); z.net = !!np; z.root = np ? rootOf(np.o) : null; }
  for (const s of g.soldiers) {
    const M = isMain(s), role = roleOf(s), eng = role === ROLES.eng, ord = s.home.ob || (s.chief && !g.stoneGo) ? 'auto' : squadOrd();
    if (s.hp <= 0) { if (M && !s.down) { s.down = true; squadDown(s); s.hp = 0; } s.respawnT -= dt; if (s.respawnT <= 0) { s.down = s.rest = false; s.hp = s.max; s.x = s.home.x; s.y = s.home.y; } continue; }
    if (riding(s)) continue;
    // defend: run to the stretch of wall under attack (or at whatever got inside), then fall back to the post
    let px, py, help = null; const B = s.home.ob;
    // left to himself the LT pulls badly hurt soldiers out until they are patched up
    if (!B && ord === 'auto') { if (s.hp < s.max * (s.chief ? 0.2 : 0.25)) s.rest = true; else if (s.hp > s.max * 0.7) s.rest = false; } else s.rest = false;
    let op = !B && inOp(s) ? g.op : null; if (op && s.hp < s.max * 0.25) { op.team = op.team.filter(i => i !== s.i); s.rest = true; op = null; }
    const post = M && !op && card(s.i).post ? obOf(card(s.i).post) : null; if (M && card(s.i).post && !obOf(card(s.i).post)) card(s.i).post = null;
    const back = ord === 'back' || s.rest, sick = M && role === ROLES.medic && ord === 'auto' && !back ? patientFor(s) : null;
    const work = s.i === STONE_ID && !op && !back ? stoneWork(s) : null, close = work && nearestZombie(s, 220);
    const th = work && !close ? null : B ? fwdThreat(s) : op || post || ord !== 'auto' || back || sick ? null : s.chief ? stoneThreat(s) : threatFor(s);
    if (th) s.job = null;
    if (op) {   // on a mission: stay with the leader, then spread out around the nest
      const k = s.i * 2.399, q = opLeader(), far = Math.hypot(op.tgt.x - s.x, op.tgt.y - s.y);
      if (op.kind === 'nest' && far < 330) { px = op.tgt.x + Math.cos(k) * 165; py = op.tgt.y + Math.sin(k) * 125; if (far < 240 && far > 100) { px = s.x; py = s.y; } }
      else if (q === g.hero && q.dead) { px = s.x; py = s.y; }
      else { px = q.x + Math.cos(k) * (60 + (s.i % 3) * 22); py = q.y + 20 + Math.sin(k) * 50; if (Math.hypot(px - s.x, py - s.y) < 40) { px = s.x; py = s.y; } }
    } else if (post) {   // sent to another base: fight for it as if it were his own
      const cx = (post.x0 + post.x1) / 2, cy = (post.y0 + post.y1) / 2, k = s.i * 2.399; let z = null, bd = 520; for (const q of g.zombies) if (q.hp > 0 && q.type !== 'nest') { const d = Math.hypot(q.x - cx, q.y - cy); if (d < bd) { bd = d; z = q; } }
      px = clamp((z ? z.x : cx + Math.cos(k) * 110), post.x0 + 50, post.x1 - 50); py = clamp((z ? z.y : cy + 40 + Math.sin(k) * 60), post.y0 + 50, post.y1 - 40); if (z && dist(s, z) < 170) { px = s.x; py = s.y; }
    } else if (!B && ord === 'follow' && !g.hero.dead) {
      const k = s.i * 2.399, r = s.chief ? 60 : 70 + (s.i % 3) * 24; px = g.hero.x + Math.cos(k) * r; py = g.hero.y + 20 + Math.sin(k) * r * 0.7;
      if (Math.hypot(px - s.x, py - s.y) < 40) { px = s.x; py = s.y; }
    } else if (!B && back) { const k = s.i * 2.399; px = HQ.x + Math.cos(k) * 105; py = HQ.y + 70 + Math.sin(k) * 35; }
    else if (sick) { px = sick.x + 34; py = sick.y + 12; if (dist(s, sick) < 90) { px = s.x; py = s.y; } }
    else if (!B && ord === 'hold') [px, py] = s.chief ? [s.home.x, s.home.y] : POSTS[s.i];
    else if (th) {
      const k = s.i * 2.399, ox = Math.cos(k) * 46, oy = Math.sin(k) * 30;
      if (B && th.x > B.x0 - 140 && th.x < B.x1 + 140 && th.y > B.y0 - 140 && th.y < B.y1 + 140) {
        px = clamp(th.x + ox * 0.9, B.x0 + 50, B.x1 - 50); py = clamp(th.y + oy * 0.8, B.y0 + 45, B.y1 - 40); if (dist(s, th) < 140) { px = s.x; py = s.y; }
      } else if (nearMain(th)) {
        if (inside(th)) { px = th.x + ox; py = th.y + oy; if (dist(s, th) < 150) { px = s.x; py = s.y; } }
        else { px = clamp(th.x, C.x0 + 60, C.x1 - 60) + ox; py = clamp(th.y, C.y0 + 75, C.y1 - 55) + oy * 0.6; }
        px = clamp(px, C.x0 + 45, C.x1 - 45); py = clamp(py, C.y0 + 60, C.y1 - 40);
      } else {
        // out at a linked forward base or in a corridor: go and help
        [px, py] = netPoint(th) || [th.x, th.y]; px += ox * 0.6; py += oy * 0.6;
        if (dist(s, th) < 150) { px = s.x; py = s.y; }
      }
    } else if (work) {   // third in command: builds and repairs the defence line
      px = work.x; py = work.y;
      if (Math.hypot(px - s.x, py - s.y) < 30) { px = s.x; py = s.y; s.bt = (s.bt || 0) + dt; if (Math.random() < dt * 8) g.fx.push({ k: 'spark', x: s.x + rand(-20, 20), y: s.y - 20, vx: rand(-80, 80), vy: rand(-160, -60), t: 0, life: 0.4 }); if (s.bt >= work.t) { s.work = null; s.bt = 0; finishJob(work, '★'); } }
      else if ((work.age = (work.age || 0) + dt) > 60) { s.work = null; if (work.o) { g.orders = g.orders.filter(q => q !== work.o); refundOrder(work.o); (g.badSpots = g.badSpots || []).push({ x: work.o.x, y: work.o.y }); } }
    } else if (!B && g.gatePost && (s.chief || s.i % 2 === 0)) {   // called to a gate: be there before the horde is
      const k = s.i * 2.399, q = g.gatePost; px = clamp(q.x + (s.chief ? 0 : Math.cos(k) * 58), C.x0 + 45, C.x1 - 45); py = clamp(q.y + (s.chief ? 0 : Math.sin(k) * 34), C.y0 + 60, C.y1 - 40); s.job = null;
    } else if (B && s.k % 2 === 0 && (help = mainTrouble(s)) && !nearBases(help.x, help.y, 0) && !g.zombies.some(z => z.hp > 0 && z.type !== 'nest' && z.x > B.x0 - 500 && z.x < B.x1 + 500 && z.y > B.y0 - 500 && z.y < B.y1 + 500)) {
      // its own base is quiet: half the squad runs to help the main base
      const k = s.i * 2.399; px = clamp(help.x + Math.cos(k) * 46, C.x0 + 45, C.x1 - 45); py = clamp(help.y + Math.sin(k) * 30, C.y0 + 60, C.y1 - 40);
      if (dist(s, help) < 170) { px = s.x; py = s.y; }
      s.job = null;
    } else if ((s.job = repairJob(s, B, s.chief || eng ? 1 : FIX_TO))) {
      // nothing to shoot: patch up its base (soldiers keep things standing, up to 70%)
      px = s.job.x; py = s.job.y;
      if (Math.hypot(px - s.x, py - s.y) < 40) { const o = s.job.o; o.hp = Math.min(o.max * (s.chief || eng ? 1 : FIX_TO), o.hp + o.max * (s.chief ? 0.14 : eng ? 0.15 : 0.05) * dt); if (Math.random() < dt * 5) g.fx.push({ k: 'spark', x: s.job.fx + rand(-14, 14), y: s.job.fy - rand(10, 40), t: 0, life: 0.35 }); }
    } else if (B) { const o = s.chief ? [0, 75] : B.home ? HSLOT[s.k % HSLOT.length] : s.k >= 4 ? [s.k % 2 ? 110 : -110, 6] : OSLOT[s.k]; px = clamp(s.home.x + o[0], B.x0 + 50, B.x1 - 50); py = clamp(s.home.y + o[1], B.y0 + 50, B.y1 - 40); }
    else [px, py] = s.chief ? [s.home.x, s.home.y] : POSTS[s.i];
    const run = (op ? 200 : th || back || ord === 'follow' ? 190 : 150) * (op ? Math.max(0.95, role.run) : role.run), mv = walkTo(s, px, py, run, dt, 14);
    if (mv != null) { s.walk += run * dt / 16; s.ang = mv; }
    if (B || !hungry()) s.hp = Math.min(s.max, s.hp + (back && Math.hypot(HQ.x - s.x, HQ.y + 60 - s.y) < 150 ? 14 : 3) * dt);
    if (M && role === ROLES.medic && !hungry()) medicHeal(s, dt);
    s.cd -= dt;
    const z = nearestZombie(s, 300);
    if (z) {
      s.ang = Math.atan2(z.y - s.y, z.x - s.x);
      if (s.cd <= 0) { s.cd = s.chief ? 1 / 4.5 : 1 / 2.6; shoot(s, s.x + Math.cos(s.ang) * 20, s.y - 32, z, Math.min(6, 1.6 + 0.3 * g.wave) * (s.chief ? 3 : 1) * (s.home && s.home.ob && inNet(s.home.ob) ? 1.3 : 1) * (M ? role.dmg * (1 + 0.12 * stars(card(s.i))) * (stoneUp ? 1.15 : 1) * (1 + 0.1 * roomLvl('armory')) : 1) * (!B && hungry() ? 0.7 : 1) * (op && z.type === 'nest' ? 1.6 : 1), s.chief ? '#ffd24a' : '#fff3b0'); }
    }
  }
}
// ---------- upkeep: soldiers patch their own base up to 70%, the hero fixes anything near him all the way ----------
const FIX_TO = 0.7;
function repairJob(s, B, cap = FIX_TO) {
  const box = B ? { x0: B.x0 - 40, x1: B.x1 + 40, y0: B.y0 - 40, y1: B.y1 + 40 } : { x0: C.x0 - 40, x1: C.x1 + 40, y0: C.y0 - 40, y1: EXP_Y1 + 40 };
  const inB = (x, y) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1;
  if (g.zombies.some(z => z.hp > 0 && z.type !== 'nest' && Math.hypot(z.x - s.x, z.y - s.y) < 420)) return null;
  if (s.job && s.job.o.hp > 0 && s.job.o.hp < s.job.o.max * cap - 0.5) return s.job;
  let best = null, bf = cap - 0.02;
  const take = (o, x, y, fx, fy) => { if (!o || o.hp <= 0 || !inB(fx, fy)) return; const f = o.hp / o.max; if (f >= bf) return; if (g.soldiers.some(q => q !== s && q.job && q.job.o === o)) return; bf = f; best = { o, x, y, fx, fy }; };
  // stand on the inside of a wall or gate
  const cx = B ? (B.x0 + B.x1) / 2 : (C.x0 + C.x1) / 2, cy = B ? (B.y0 + B.y1) / 2 : (C.y0 + C.y1) / 2;
  const stand = (x, y) => { const d = Math.hypot(cx - x, cy - y) || 1; return [x + (cx - x) / d * 45, y + (cy - y) / d * 45]; };
  for (const id in g.wallHp) { const q = SEC[id]; if (!q || !secLive(q) || (B ? q.ob !== B.id : q.fwd)) continue; const mx = q.x + q.w / 2, my = q.y + q.h / 2; take(g.wallHp[id], ...stand(mx, my), mx, my); }
  for (const gid in g.gates) { const G = GATES[gid]; if (!G || (B ? G.ob !== B.id : G.fwd) || linkOpen(gid)) continue; const mx = G.x + G.w / 2, my = G.y + G.h / 2; take(g.gates[gid], ...stand(mx, my), mx, my); }
  for (const st of g.structs) if (!st.broken && !st.carried && st.max && (st.kind === 'tower' || st.kind === 'bhq' || st.kind === 'post')) take(st, st.x, st.y + 40, st.x, st.y);
  return best;
}
// zombies at or inside the main base: forward and home-base squads come to help when they can
function mainTrouble(s) {
  let best = null, bd = 1e9;
  for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && nearMain(z)) { const d = dist(s, z) - (inside(z) ? 300 : 0); if (d < bd) { bd = d; best = z; } }
  return best;
}
function heroRepair(dt) {
  const h = g.hero; if (h.dead || g.zombies.some(z => z.hp > 0 && z.type !== 'nest' && Math.hypot(z.x - h.x, z.y - h.y) < 350)) return;
  let o = null, fx = 0, fy = 0;
  for (const id in g.wallHp) { const q = SEC[id], w = g.wallHp[id]; if (q && secLive(q) && w.hp > 0 && w.hp < w.max && rectDist(h.x, h.y, q) < 70) { o = w; fx = q.x + q.w / 2; fy = q.y + q.h / 2; break; } }
  if (!o) for (const gid in g.gates) { const G = GATES[gid], gt = g.gates[gid]; if (G && gt.hp > 0 && gt.hp < gt.max && rectDist(h.x, h.y, G) < 70) { o = gt; fx = G.x + G.w / 2; fy = G.y + G.h / 2; break; } }
  if (!o) for (const st of g.structs) if (!st.broken && st.max && st.hp < st.max && Math.hypot(st.x - h.x, st.y - h.y) < 90) { o = st; fx = st.x; fy = st.y; break; }
  if (!o) return;
  o.hp = Math.min(o.max, o.hp + o.max * 0.12 * dt);
  if (Math.random() < dt * 8) g.fx.push({ k: 'spark', x: fx + rand(-16, 16), y: fy - rand(10, 50), t: 0, life: 0.35 });
}
// forward squad: whatever is inside or at the forward base
function fwdThreat(s) {
  // its own base and corridor first; once linked, it also runs to help the main base and the other linked bases
  let best = null, bd = 1e9; const B = s.home.ob, stay = staysHome(s, B), bx = (B.x0 + B.x1) / 2, by = (B.y0 + B.y1) / 2;
  for (const z of g.zombies) {
    if (z.hp <= 0 || z.type === 'nest') continue;
    let d;
    if (z.x > B.x0 - 140 && z.x < B.x1 + 140 && z.y > B.y0 - 140 && z.y < B.y1 + 140) d = dist(s, z) - 1600;
    else if (Math.hypot(z.x - bx, z.y - by) > (stay ? 480 : HELP_R)) continue;
    else if (inNet(B) && z.net && netPoint(z, B)) d = dist(s, z) - 200;
    else if (stay) continue;
    else if (toMain(B) && nearMain(z)) d = dist(s, z) + (inside(z) ? -100 : 200);
    else if (inNet(B) && z.net && rootOf(B) === z.root) d = dist(s, z) + 400;
    else continue;
    if (d < bd) { bd = d; best = z; }
  }
  return best;
}
// the zombie a soldier should deal with: anything inside, or hitting the walls, nearest first
function threatFor(s) {
  let best = null, bd = 1e9;
  for (const z of g.zombies) {
    if (z.hp <= 0) continue;
    const nm = nearMain(z);
    if (!nm && z.root !== 'main') continue;
    const d = dist(s, z) - (inside(z) ? 400 : 0) + (nm ? 0 : 250);
    if (d < bd) { bd = d; best = z; }
  }
  return best;
}
function updateStructs(dt) {
  if (g.carry && g.carry.kind === 'tower') { g.carry.s.x = g.hero.x; g.carry.s.y = g.hero.y + 34; }
  // while its supply line holds, each outpost patches itself up between waves
  const calm = g.toSpawn === 0 && !g.zombies.some(z => z.type !== 'nest' && !z.fromNest);
  for (const o of g.obs) {
    const on = obOn(o);
    if (o.on && !on) g.banner = { text: '⚡ SUPPLY LINE CUT ⚡', t: 0, col: '#ff5050', sub: 'FORWARD BASE ' + o.n + ' GUNS ARE DOWN' };
    o.on = on;
    if (!on || !calm) continue;
    o.fixT = (o.fixT || 0) - dt;
    if (o.fixT > 0) continue;
    o.fixT = 1.2;
    const lost = [...g.wallLost].find(id => SEC[id] && SEC[id].ob === o.id), gate = [...'NSWE'].map(k => o.id + k).find(id => g.gates[id] && g.gates[id].hp <= 0);
    if (lost) { g.wallLost.delete(lost); raiseWall(lost); sfx('build'); }
    else if (gate) { g.gates[gate] = obGate(o); sfx('build'); }
  }
  for (const s of g.structs) {
    if (s.kind === 'post') { s.pop = (s.pop || 0) + dt; s.hitT = (s.hitT || 0) - dt; if (!s.broken && g.zombies.length === 0) s.hp = Math.min(s.max, s.hp + s.max * 0.2 * dt); continue; }
    s.pop += dt; s.fireT += dt;
    if (s.kind === 'bhq') { s.pop = (s.pop || 0) + dt; s.hitT = (s.hitT || 0) - dt; if (!s.broken && !g.zombies.some(z => z.goal && z.hp > 0)) s.hp = Math.min(s.max, s.hp + s.max * 0.05 * dt); continue; }
    if (s.kind !== 'tower') continue;
    s.hitT = (s.hitT || 0) - dt;
    if (s.broken) { if (Math.random() < dt * 4) g.fx.push({ k: 'smoke', x: s.x + rand(-20, 20), y: s.y - 30, t: 0, life: 1.2, sz: rand(16, 26) }); continue; }
    if (g.zombies.length === 0) s.hp = Math.min(s.max, s.hp + s.max * 0.2 * dt);
    if (s.carried || (s.ob && !(obOf(s.ob) || {}).on)) continue;
    if (s.type === 'light') { lightAim(s, dt); continue; }
    if (s.type === 'watch') { s.aim = (s.aim || 0) + dt * 0.4; continue; }
    const bz = towerBoost(s), T = bz > 1 ? boostedT(s.type) : TOWER[s.type], range = (T.range + 15 * (s.lvl - 1)) * (bz > 1 ? 1.15 : 1) * (wx('sand') ? 0.75 : 1) * watchBoost(s);
    if (s.type === 'sniper' && g.night) lightAim(s, dt, sniperLen(s));
    const z = s.type === 'sniper' ? (g.night && s.tgt && s.tgt.hp > 0 && s.tgt.lit && Math.hypot(s.tgt.x - s.x, s.tgt.y - s.y) < range ? s.tgt : toughest(s, range)) : s.type === 'mortar' ? crowd(s, range) : nearestZombie(s, range);
    s.cd -= dt * (1 + 0.5 * linkPow(s)); s.beam = null;
    s.kick = Math.max(0, (s.kick || 0) - dt * 9);
    s.spinV = Math.max(0, (s.spinV || 0) - dt * 14); s.spin = (s.spin || 0) + s.spinV * dt;
    if (s.aim == null) s.aim = -Math.PI / 2;
    // no target: sweep slowly left and right, looking up the road
    const want = z ? Math.atan2(z.y - s.y, z.x - s.x) : -Math.PI / 2 + Math.sin(g.time * 0.7 + s.x * 0.01) * 1.1;
    s.aim = lerpAngle(s.aim, want, dt * (z ? 10 : 2.2)); s.ang = s.aim;
    if (!z) continue;
    if (s.type === 'gun') s.spinV = Math.min(s.lvl >= 2 ? 40 : 14, s.spinV + dt * 90);
    if (angDiff(s.aim, want) > 0.35) continue;
    if (s.type === 'laser') { hurtZombie(z, T.dps(s.lvl) * dt); s.beam = z; s.fireT = 0; sfx('laser'); continue; }
    if (s.cd > 0) continue;
    s.cd = 1 / T.rate(s.lvl); s.fireT = 0; s.kick = 1;
    if (s.type === 'gun') {
      s.barrel = (s.barrel || 0) ^ 1;
      const m = headPos(s, s.lvl >= 2 ? 0 : s.barrel ? 8 : -8); s.mz = m;
      shoot(s, m.x, m.y, z, T.dmg(s.lvl), '#ffe08a');
      // brass casings fly out of the side of the turret
      const side = s.aim + Math.PI / 2 * (Math.random() < 0.5 ? 1 : -1);
      g.fx.push({ k: 'shell', x: s.x, y: s.y, z: 86, vx: Math.cos(side) * rand(60, 120), vy: Math.sin(side) * rand(20, 50), vz: rand(120, 200), rot: rand(0, 6), t: 0, life: 0.9 });
    }
    if (s.type === 'pill') { const m = { x: s.x + Math.cos(s.aim) * 76, y: s.y - 28 + Math.sin(s.aim) * 43 }; shoot(s, m.x, m.y, z, T.dmg(s.lvl), '#ffe08a'); g.fx.push({ k: 'mflash', x: m.x, y: m.y, a: s.aim, f: 1, sz: 40, t: 0, life: 0.05 }); }
    if (s.type === 'mg') {
      s.barrel = (s.barrel || 0) ^ 1;
      const m = headPos(s);
      shoot(s, m.x, m.y, z, T.dmg(s.lvl), '#ffe08a');
      g.fx.push({ k: 'shell', x: s.x, y: s.y, z: 80, vx: rand(-90, 90), vy: rand(-20, 40), vz: rand(120, 200), rot: rand(0, 6), t: 0, life: 0.9 });
    } else if (s.type === 'sniper') {
      const m = { x: s.x + Math.cos(s.aim) * 46, y: s.y - 84 + Math.sin(s.aim) * 22 };
      g.fx.push({ k: 'mflash', x: m.x, y: m.y, a: s.aim, f: 3, sz: 60, t: 0, life: 0.07 });
      shoot(s, m.x, m.y, z, T.dmg(s.lvl), '#ffffff'); sfx('boom');
    } else if (s.type === 'mortar') {
      const m = { x: s.x, y: s.y - 40 }, d = Math.hypot(z.x - m.x, z.y - m.y);
      for (let i = 0; i < 4; i++) g.fx.push({ k: 'smoke', x: m.x + rand(-10, 10), y: m.y + rand(-8, 4), t: -i * 0.04, life: 0.9, sz: rand(16, 26) });
      g.missiles.push({ lob: true, x0: m.x, y0: m.y, x: m.x, y: m.y, tx: z.x + rand(-25, 25), ty: z.y + rand(-15, 15), t: 0, dur: 0.9 + d / 900, dmg: T.dmg(s.lvl), splash: T.splash, hgt: 160 + d * 0.35 });
      sfx('boom'); g.shake = Math.max(g.shake, 0.04);
    } else if (s.type === 'cannon') {
      const m = headPos(s);
      g.fx.push({ k: 'mflash', x: m.x, y: m.y, a: s.aim, f: 3, sz: 90, t: 0, life: 0.09 });
      for (let i = 0; i < 3; i++) g.fx.push({ k: 'smoke', x: m.x + rand(-8, 8), y: m.y + rand(-6, 6), t: -i * 0.03, life: 0.7, sz: rand(14, 22) });
      const d = Math.hypot(z.x - m.x, z.y - m.y);
      g.missiles.push({ lob: true, x0: m.x, y0: m.y, x: m.x, y: m.y, tx: z.x + rand(-10, 10), ty: z.y, t: 0, dur: 0.25 + d / 700, dmg: T.dmg(s.lvl), splash: T.splash, hgt: 40 + d * 0.25 });
      sfx('boom'); g.shake = Math.max(g.shake, 0.05);
    }
    const mz = HEADS[s.type] ? headPos(s) : { x: s.x + Math.cos(s.ang) * 30, y: s.y - 92 };
    if (s.type === 'missile') { for (let i = 0; i < 3; i++) g.fx.push({ k: 'smoke', x: mz.x + rand(-14, 14), y: mz.y + rand(-6, 6), t: -i * 0.04, life: 0.8, sz: rand(18, 28) }); g.missiles.push({ x: mz.x, y: mz.y, tx: z.x, ty: z.y, z, t: 0, dmg: T.dmg(s.lvl), splash: T.splash }); sfx('missile'); }
    else if (s.type === 'tesla') {
      let cur = { x: s.x, y: headPos(s).y + 28 }, hit = new Set();
      for (let i = 0; i < T.chain + s.lvl - 1; i++) {
        const n = nearestZombie(cur, i ? 140 : range + 40, q => !hit.has(q)); if (!n) break;
        hit.add(n); g.bolts.push(bolt(cur.x, cur.y, n.x, n.y - n.w * 0.5)); hurtZombie(n, T.dmg(s.lvl)); n.slow = 0.6; cur = n;
      }
      sfx('zap');
    }
  }
  // electric gates zap the zombies hitting them; gates patch themselves up between waves
  for (const gid in g.gates) {
    const gt = g.gates[gid], G = GATES[gid];
    if (gt.hp <= 0) continue;
    gt.hitT -= dt;
    if (gt.electric) {
      gt.cd -= dt;
      if (gt.cd <= 0) {
        gt.cd = 0.55;
        let n = 0;
        for (const z of g.zombies) {
          if (z.hp <= 0 || n >= 5) continue;
          const nx = clamp(z.x, G.x, G.x + G.w), ny = clamp(z.y, G.y, G.y + G.h);
          if (Math.hypot(z.x - nx, z.y - ny) > 80) continue;
          n++; g.bolts.push(bolt(nx, ny - 40, z.x, z.y - z.w * 0.5)); hurtZombie(z, 4 + g.wave * 0.6); z.slow = 0.5;
        }
        if (n) sfx('zap');
      }
    }
    if (g.zombies.length === 0) gt.hp = Math.min(gt.max, gt.hp + gt.max * 0.15 * dt);
  }
  for (const id in g.wallHp) { const w = g.wallHp[id]; w.hitT -= dt; if (g.zombies.length === 0) w.hp = Math.min(w.max, w.hp + w.max * 0.15 * dt); }
}
// towers in a linked base hit 25% harder and reach 15% further
const towerBoost = s => s.ob && obOf(s.ob) && inNet(obOf(s.ob)) ? 1.25 : 1;
const _bt = {};
function boostedT(type) { const T = TOWER[type]; return _bt[type] || (_bt[type] = Object.assign({}, T, T.dmg ? { dmg: l => T.dmg(l) * 1.25 } : {}, T.dps ? { dps: l => T.dps(l) * 1.25 } : {})); }
function bolt(x0, y0, x1, y1) {
  const pts = [[x0, y0]], n = 6;
  for (let i = 1; i < n; i++) pts.push([x0 + (x1 - x0) * i / n + rand(-10, 10), y0 + (y1 - y0) * i / n + rand(-10, 10)]);
  pts.push([x1, y1]);
  return { pts, t: 0 };
}
// ---------- airstrike: the super weapon ----------
const STRIKE_CD = 25;
const strikeCost = () => 150 + 50 * (g.strikes || 0);
const strikeBtn = () => ({ x: W - 58, y: H - 170, r: 40 });
// ---------- helicopter: tap 🚁, tap the map; it flies there, fights until its fuel runs out, then flies home to refuel ----------
const HELI_FUEL = 28, HELI_REFUEL = 25, HELI_COST = 150, HELI_ALT = 150;
const heliFuel = () => HELI_FUEL * (1 + 0.25 * Math.max(0, roomLvl('hangar') - 1) + 0.4 * perk('motor'));
const heliBtn = () => ({ x: W - 160, y: H - 170, r: 36 });
const heliModeBtn = () => ({ x: W - 160, y: H - 252, r: 28 });
const HELI_GUARD = 260;
// its own pad: in the middle of the main base at first, then at the back once the south area is added
const heliPad = () => g.expanded ? mpo(1075, 2425) : mpo(900, 1893);
const HELI_PAD_R = 52;
function drawHelipad() {
  if (!roomOn('hangar') && !g.heli) return;
  const P = heliPad(), r = HELI_PAD_R;
  ctx.save(); ctx.translate(P.x, P.y);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(-r - 4, -r + 6, 2 * r + 8, 2 * r + 4);
  ctx.fillStyle = '#7d848c'; ctx.fillRect(-r, -r, 2 * r, 2 * r);
  ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 6; ctx.setLineDash([16, 10]); ctx.strokeRect(-r + 8, -r + 8, 2 * r - 16, 2 * r - 16); ctx.setLineDash([]);
  ctx.strokeStyle = '#f2f2f2'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, r * 0.66, 0, 6.283); ctx.stroke();
  ctx.fillStyle = '#f2f2f2'; ctx.font = '900 ' + Math.round(r * 0.9) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('H', 0, 4); ctx.textBaseline = 'alphabetic';
  for (const [x, y] of [[-r, -r], [r, -r], [-r, r], [r, r]]) { ctx.fillStyle = g.heli && g.heli.st === 'back' && Math.sin(g.time * 10) > 0 ? '#ff3b30' : '#3fd0ff'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.283); ctx.fill(); }
  ctx.restore();
}
function heliTap(p) {
  const h = g.heli || (g.heli = Object.assign({ st: 'pad', fuel: heliFuel(), cd: 0, ang: -1.57, spin: 0, rk: 0, gun: 0 }, heliPad()));
  // screen -> ground
  const cs = window.R3D && R3D.ok ? R3D.cos : 1, wx = p.x / ZOOM + g.cam.x, wy = p.y / (ZOOM * cs) + g.cam.y;
  g.heliAim = false;
  if (h.st === 'pad') {
    if (h.cd > 0) { sfx('deny'); return; }
    if (g.coins < HELI_COST) { sfx('deny'); g.texts.push({ x: g.hero.x, y: g.hero.y - 100, text: 'Need ● ' + HELI_COST, t: 0 }); return; }
    g.coins -= HELI_COST; h.fuel = heliFuel(); g.banner = { text: '🚁 GUNSHIP UP! 🚁', t: 0, col: '#ffd24a', sub: 'TAP 🚁 AGAIN TO SEND IT SOMEWHERE ELSE' };
  } else if (h.st === 'back') return;
  h.mode = g.heliMode || 'def'; h.st = 'fly'; h.tx = clamp(wx, MX0 + 40, MX1 - 40); h.ty = clamp(wy, MY0 + 40, MY1 - 40); h.orb = 0;
  g.fx.push({ k: 'pillar', x: h.tx, y: h.ty, t: 0, life: 0.8 }); sfx('pay');
}
// ---------- rewards for connecting bases: more gunships, then missile support ----------
const NET_PERKS = [[3, '2nd gunship 🚁'], [5, 'missile support 🚀'], [7, '3rd gunship 🚁'], [9, 'double missiles 🚀']];
const netNext = () => { const n = netCount(), p = NET_PERKS.find(q => q[0] > n); return p ? 'next at ' + p[0] + ': ' + p[1] : 'all support unlocked'; };
// the thickest group of zombies near your people or bases, skipping spots already covered
function supportSpot(min, skip = []) {
  const Z = g.zombies.filter(z => z.hp > 0 && z.type !== 'nest'); let best = null, bn = min - 1;
  for (let i = 0, st = Math.max(1, Math.floor(Z.length / 60)); i < Z.length; i += st) { const z = Z[i];
    if (skip.some(q => Math.hypot(q.x - z.x, q.y - z.y) < 420) || !(nearBases(z.x, z.y, 450) || (z.x > C.x0 - 450 && z.x < C.x1 + 450 && z.y > C.y0 - 450 && z.y < EXP_Y1 + 450) || Math.hypot(z.x - g.hero.x, z.y - g.hero.y) < 450)) continue;
    let n = 0; for (const q of Z) if (Math.abs(q.x - z.x) < 150 && Math.abs(q.y - z.y) < 150) n++; if (n > bn) { bn = n; best = { x: z.x, y: z.y, n }; } }
  return best;
}
function updateNetSupport(dt) {
  const n = netCount(), tier = NET_PERKS.filter(p => p[0] <= n).length;
  if (tier > (g.netTier || 0) && !g.banner) { g.netTier = (g.netTier || 0) + 1; const p = NET_PERKS[g.netTier - 1]; g.banner = { text: p[1].toUpperCase(), t: 0, col: '#ffd24a', sub: p[0] + ' BASES CONNECTED · IT WORKS BY ITSELF, FREE' }; sfx('build'); }
  // extra gunships fly in from off the map to wherever the fight is, then leave to refuel
  const want = n >= 7 ? 2 : n >= 3 ? 1 : 0; g.wing = g.wing || []; while (g.wing.length < want) g.wing.push({ st: 'away', cd: 2 + g.wing.length * 6, ang: 0, spin: 0, rk: 0, gun: 0, orb: 0, fuel: 0 });
  g.wing = g.wing.filter((h, i) => i < want || h.st !== 'away');
  g.wing.forEach((h, i) => {
    h.spin += dt * 32;
    if (h.st === 'away') { h.cd -= dt; if (h.cd > 0) return; h.cd = 1; const t = supportSpot(5, g.wing.filter(q => q !== h && q.st === 'fly').map(q => ({ x: q.tx, y: q.ty }))) || supportSpot(12); if (!t) return;
      const side = t.x < (MX0 + MX1) / 2 ? MX0 - 200 : MX1 + 200; Object.assign(h, { st: 'fly', x: side, y: t.y + rand(-300, 300), alt: HELI_ALT, tx: t.x, ty: t.y, orb: i * 3, fuel: heliFuel(), re: 3 }); g.texts.push({ x: t.x, y: t.y - 120, text: '🚁 Gunship ' + (i + 2) + ' inbound', t: -0.5 }); return; }
    if (h.st === 'fly' && (h.re -= dt) <= 0) { h.re = 2; const t = supportSpot(3, g.wing.filter(q => q !== h && q.st === 'fly').map(q => ({ x: q.tx, y: q.ty }))); if (t) { h.tx = t.x; h.ty = t.y; h.idle = 0; } else if ((h.idle = (h.idle || 0) + 1) > 3) h.fuel = 0; }
    if (heliFly(h, dt, { x: h.x < (MX0 + MX1) / 2 ? MX0 - 250 : MX1 + 250, y: h.y }, 'def')) { h.st = 'away'; h.cd = 18; }
  });
  // missile support: a salvo on the thickest group, no friendly fire
  if (n >= 5 && (g.salvoT = (g.salvoT == null ? 6 : g.salvoT) - dt) <= 0) {
    const t = supportSpot(6); g.salvoT = t ? (n >= 9 ? 15 : 22) : 2;
    if (t) { g.salvo = g.salvo || []; const k = n >= 9 ? 8 : 4; for (let i = 0; i < k; i++) { const a = i * 2.4, r = i ? 45 + 22 * Math.sqrt(i) : 0; g.salvo.push({ x: t.x + Math.cos(a) * r, y: t.y + Math.sin(a) * r * 0.7, t: -1.1 - i * 0.16 }); } g.texts.push({ x: t.x, y: t.y - 130, text: '🚀 Missile support!', t: -0.6 }); sfx('missile'); }
  }
  for (const m of g.salvo || []) { m.t += dt; if (m.t >= 0) { boom(m.x, m.y, 165); sfx('boom'); g.shake = Math.max(g.shake, 0.2); for (const z of g.zombies) if (Math.hypot(z.x - m.x, z.y - m.y) < 105) hurtZombie(z, 40 + g.wave * 8, { x: m.x, y: m.y }); } }
  if (g.salvo) g.salvo = g.salvo.filter(m => m.t < 0);
}
function drawNetSupport(cs) {
  for (const h of g.wing || []) if (h.st !== 'away') upright(h.y, cs, () => { drawVeh('heli', h.x, h.y, h.ang, { alt: h.alt, spin: h.spin }); bar(h.x, h.y - h.alt * 0.82 - 92, 64, 7, clamp(h.fuel / heliFuel(), 0, 1), '#7dff6a'); });
  for (const m of g.salvo || []) {
    const k = clamp(-m.t / 0.7, 0, 1); ctx.save(); ctx.strokeStyle = 'rgba(255,90,60,' + (0.45 + 0.4 * Math.sin(g.time * 18)) + ')'; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(m.x, m.y, 40 + 50 * k, (40 + 50 * k) * 0.6, 0, 0, 6.283); ctx.stroke();
    if (k < 1) { const x = m.x - 260 * k, y = m.y - 700 * k; ctx.translate(x, y); ctx.rotate(Math.atan2(700, 260)); const f = ctx.createLinearGradient(-130, 0, -16, 0); f.addColorStop(0, 'rgba(220,220,220,0)'); f.addColorStop(0.7, 'rgba(235,225,210,0.6)'); f.addColorStop(1, 'rgba(255,170,60,0.95)'); ctx.fillStyle = f; ctx.beginPath(); ctx.moveTo(-130, 0); ctx.lineTo(-16, -7); ctx.lineTo(-16, 7); ctx.fill();
      ctx.fillStyle = '#5d6a45'; ctx.fillRect(-18, -6, 36, 12); ctx.fillStyle = '#e9e4d6'; ctx.fillRect(4, -6, 5, 12); ctx.fillStyle = '#c8322b'; ctx.beginPath(); ctx.moveTo(18, -6); ctx.lineTo(32, 0); ctx.lineTo(18, 6); ctx.fill(); ctx.fillStyle = '#39422b'; ctx.beginPath(); ctx.moveTo(-18, -6); ctx.lineTo(-26, -13); ctx.lineTo(-8, -6); ctx.moveTo(-18, 6); ctx.lineTo(-26, 13); ctx.lineTo(-8, 6); ctx.fill(); }
    ctx.restore();
  }
}
function updateHeliRk(dt) {
  g.heliRk = (g.heliRk || []).filter(r => { r.t += dt; if (r.t >= 0.22) { boom(r.x, r.y, 90); sfx('boom'); for (const z of g.zombies) if (Math.hypot(z.x - r.x, z.y - r.y) < 75) hurtZombie(z, 30 + g.wave * 5, { x: r.x, y: r.y }); return false; } return true; });
}
function updateHeli(dt) {
  updateHeliRk(dt); updateNetSupport(dt);
  const h = g.heli; if (!h) return;
  h.spin += dt * (h.st === 'pad' ? (h.cd > 0 ? 4 : 10) : 32);
  if (h.st === 'pad') { h.cd = Math.max(0, h.cd - dt); const P = heliPad(); h.x = P.x; h.y = P.y; h.alt = Math.max(0, (h.alt || 0) - dt * 120); return; }
  if (heliFly(h, dt, heliPad(), g.heliMode || 'def')) { h.st = 'pad'; h.cd = HELI_REFUEL; h.fuel = heliFuel(); }
}
// one gunship in the air; true once it is back home
function heliFly(h, dt, home, mode) {
  let tx = h.tx, ty = h.ty;
  if (h.st === 'back') { tx = home.x; ty = home.y; }
  else { h.fuel -= dt; if (h.fuel <= 0) { h.st = 'back'; if (h === g.heli) g.banner = { text: '🚁 GUNSHIP LOW ON FUEL', t: 0, col: '#ffb02e', sub: 'FLYING HOME TO REFUEL' }; } }
  h.alt = Math.min(HELI_ALT, (h.alt || 0) + dt * 120);
  const d = Math.hypot(tx - h.x, ty - h.y);
  if (h.st === 'fly' && d < 140) { h.orb += dt * 0.9; tx = h.tx + Math.cos(h.orb) * 110; ty = h.ty + Math.sin(h.orb) * 70; }
  const dx = tx - h.x, dy = ty - h.y, dd = Math.hypot(dx, dy), sp = h.st === 'back' ? 420 : 360;
  if (dd > 4) { const k = Math.min(1, sp * dt / dd); h.x += dx * k; h.y += dy * k; }
  if (h.st === 'back' && dd < 10) return true;
  // weapons: a fast machine gun on the nearest zombie, rockets into the thickest group
  const atk = mode === 'atk', near = (q, r) => Math.hypot(q.x - h.tx, q.y - h.ty) < r;
  const z = h.st === 'fly' ? nearestZombie(h, 380, q => near(q, atk ? 200 : HELI_GUARD)) : null;
  const want = z ? Math.atan2(z.y - h.y, z.x - h.x) : Math.atan2(dy, dx);
  let da = want - h.ang; while (da > Math.PI) da -= 6.283; while (da < -Math.PI) da += 6.283; h.ang += da * Math.min(1, dt * 5);
  if (h.st === 'back') return;
  h.gun -= dt; h.rk -= dt;
  if (atk && h.rk <= 0 && Math.hypot(h.tx - h.x, h.ty - h.y) < 260) { h.rk = 0.8; for (const sgn of [-1, 1]) { const rx = h.tx + rand(-30, 30), ry = h.ty + rand(-20, 20); g.tracers.push({ x0: h.x + sgn * 16, y0: h.y - HELI_ALT, x1: rx, y1: ry, t: 0, col: '#ff9a3a' }); g.heliRk.push({ x: rx, y: ry, t: sgn < 0 ? 0 : -0.1 }); } sfx('missile'); }
  if (!z) return;
  if (h.gun <= 0) { h.gun = 0.09; shoot(null, h.x + Math.cos(h.ang) * 30, h.y - HELI_ALT + 10, z, 3 + g.wave * 0.45, '#ffe08a'); }
  if (!atk && h.rk <= 0) {
    h.rk = 1.1; let best = z, bn = 0;
    for (const o of g.zombies) { if (o.hp <= 0 || Math.hypot(o.x - h.x, o.y - h.y) > 380 || !near(o, HELI_GUARD)) continue; let n = 0; for (const q of g.zombies) if (Math.abs(q.x - o.x) < 70 && Math.abs(q.y - o.y) < 70) n++; if (n > bn) { bn = n; best = o; } }
    for (const sgn of [-1, 1]) { const rx = best.x + rand(-20, 20), ry = best.y + rand(-14, 14); g.tracers.push({ x0: h.x + sgn * 16, y0: h.y - HELI_ALT, x1: rx, y1: ry, t: 0, col: '#ff9a3a' }); g.heliRk.push({ x: rx, y: ry, t: sgn < 0 ? 0 : -0.1 }); }
    sfx('missile');
  }
}
function drawHeli(cs) {
  const h = g.heli; if (!h) return;
  const alt = h.alt || 0;
  upright(h.y, cs, () => {
    if (!flat3d()) drawVeh('heli', h.x, h.y, h.ang, { alt, spin: h.spin });
    if (h.st !== 'pad') bar(h.x, h.y - alt * 0.82 - 92, 64, 7, Math.max(0, h.fuel) / heliFuel(), h.fuel < 6 ? '#ff4a3a' : '#ffb02e');
  });
  if (h.st === 'fly' && h.tx != null) { const atk = g.heliMode === 'atk', R = atk ? 200 : HELI_GUARD; ctx.save(); ctx.strokeStyle = atk ? 'rgba(255,80,60,0.85)' : 'rgba(90,170,255,0.85)'; ctx.lineWidth = 4; ctx.setLineDash([12, 10]); ctx.lineDashOffset = -g.time * 30; ctx.beginPath(); ctx.ellipse(h.tx, h.ty, R, R * 0.62, 0, 0, 6.283); ctx.stroke(); if (atk) { ctx.setLineDash([]); ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(h.tx - 34, h.ty); ctx.lineTo(h.tx + 34, h.ty); ctx.moveTo(h.tx, h.ty - 22); ctx.lineTo(h.tx, h.ty + 22); ctx.stroke(); ctx.beginPath(); ctx.ellipse(h.tx, h.ty, 26, 16, 0, 0, 6.283); ctx.stroke(); } ctx.restore(); }
}
// ---------- patrol car: a fast armed jeep. Tap 🚙, tap the map: it drives out through the nearest gate and patrols there ----------
const CAR_COST = 120, CAR_REBUILD = 30;
const carBtn = () => ({ x: W - 44, y: H - 330, r: 27 });
const carHome = () => g.expanded ? mpo(725, 2425) : mpo(1100, 2150);
const carMax = () => (260 + 25 * g.wave) * (1 + 0.4 * Math.max(0, roomLvl('garage') - 1) + 0.4 * perk('motor'));
const inMain = (x, y) => x > C.x0 && x < C.x1 && y > C.y0 && y < C.y1;
// each finished home base also gets its own patrol car (it arrives with the base's hero) that drives out to deal with zombies near that base
const homeOf = c => c.o ? { x: c.o.x1 - 75, y: c.o.y1 - 60 } : carHome();
const inHome = (c, x, y) => c.o ? x > c.o.x0 && x < c.o.x1 && y > c.o.y0 && y < c.o.y1 : inMain(x, y);
const homeGates = c => c.o ? [...'NSWE'].map(k => GATES[c.o.id + k]).filter(G => G && G.out && G.inn) : MAIN_GATES.map(k => GATES[k]);
function carGate(c, ax, ay, bx, by) { let best = null, bd = 1e9; for (const G of homeGates(c)) { const d = Math.hypot(G.inn[0] - ax, G.inn[1] - ay) + Math.hypot(G.out[0] - bx, G.out[1] - by); if (d < bd) { bd = d; best = G; } } return best; }
function carRoute(c, tx, ty) { return navPath(c.x, c.y, tx, ty, 26); }
function carRouteOld(c, tx, ty) {
  const a = inHome(c, c.x, c.y), b = inHome(c, tx, ty);
  if (a === b) return [[tx, ty]];
  const G = carGate(c, a ? c.x : tx, a ? c.y : ty, a ? tx : c.x, a ? ty : c.y);
  if (!G) return [[tx, ty]];
  return a ? [G.inn, G.out, [tx, ty]] : [G.out, G.inn, [tx, ty]];
}
// patrol route, the way real patrols and game guards work: a list of checkpoints driven in order,
// looping (1-2-3-1) or back and forth (1-2-3-2-1); the car stops at each one to look around,
// stops to fight anything it runs into, then carries on where it left off
const CAR_PTS = 6, CAR_CHECK = 4;
const planBtns = () => ({ go: { x: W / 2 + 95, y: H - 118, w: 150, h: 52 }, undo: { x: W / 2 - 95, y: H - 118, w: 150, h: 52 }, mode: { x: W / 2, y: H - 180, w: 230, h: 46 } });
const inBtn = (p, b) => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.y - b.y) < b.h / 2;
function carAimStart() { g.carAim = true; g.carPlan = []; g.heliAim = false; if (g.carMode == null) g.carMode = 'loop'; sfx('pay'); }
function carGo() {
  const c = g.car, P = g.carPlan || []; g.carAim = false;
  if (!c || c.st === 'wreck' || !P.length) return;
  c.route = P.map(q => [q[0], q[1]]); c.rmode = g.carMode; c.ri = 0; c.rd = 1; c.resume = true;
  c.st = 'run'; c.path = carRoute(c, c.route[0][0], c.route[0][1]); g.carPlan = [];
  g.texts.push({ x: c.x, y: c.y - 70, text: '🚙 Patrol: ' + c.route.length + (c.route.length === 1 ? ' checkpoint (guard)' : ' checkpoints · ' + (c.rmode === 'loop' ? 'loop' : 'back & forth')), t: 0 }); sfx('build');
}
function carHomeCmd(c) { const H = homeOf(c); c.st = 'home'; c.path = carRoute(c, H.x, H.y); c.route = null; c.resume = false; }
function carWorld(p) { const cs = window.R3D && R3D.ok ? R3D.cos : 1; return [clamp(p.x / ZOOM + g.cam.x, MX0 + 60, MX1 - 60), clamp(p.y / (ZOOM * cs) + g.cam.y, MY0 + 80, MY1 - 60)]; }
function carTap(p, world) {
  const c = g.car; if (!c || c.st === 'wreck') { g.carAim = false; return; }
  const B = planBtns(), P = g.carPlan || (g.carPlan = []);
  if (!world) {
    if (inBtn(p, B.go)) { if (P.length) carGo(); else { g.carAim = false; sfx('pay'); } return; }
    if (inBtn(p, B.undo)) { P.pop(); sfx('pay'); return; }
    if (P.length >= 3 && inBtn(p, B.mode)) { g.carMode = g.carMode === 'loop' ? 'pp' : 'loop'; sfx('pay'); return; }
  }
  const [wx, wy] = world || carWorld(p);
  if (!P.length && inMain(wx, wy)) { carHomeCmd(c); g.carAim = false; sfx('pay'); return; }
  if (P.length >= CAR_PTS) { sfx('deny'); return; }
  P.push([wx, wy]); g.fx.push({ k: 'pillar', x: wx, y: wy, t: 0, life: 0.6 }); sfx('pay');
}
// the main base's patrol car arrives free once every part of the main base is built
const mainBuilt = () => STEPS.filter(q => g.done.has(q.id)).length;
const mainDone = () => mainBuilt() >= STEPS.length;
function carBuy() {
  const H = carHome();
  g.car = newCar(H, [{ skin: 'hero', hero: true }, { skin: 'soldier2' }, { skin: 'soldier3' }]);
  g.banner = { text: '🚙 PATROL CAR READY', t: 0, col: '#ffd24a', sub: 'FROM THE MOTOR POOL · IT AND ITS HERO PARK ON THE P SPOT' }; sfx('build');
}
function newCar(H, crew, o) { return { o, x: H.x, y: H.y, ang: -1.57, gang: -1.57, st: 'park', hp: carMax(), cd: 0, gun: 0, path: [], crew: crew.map((q, i) => Object.assign(q, { i, x: H.x, y: H.y, out: false, hp: 1, cd: rand(0, 0.4), ang: -1.57, walk: 0 })) }; }
function addBaseCar(o) { (g.bcars = g.bcars || []).push(newCar({ x: o.x1 - 75, y: o.y1 - 60 }, [{ skin: 'soldier1' }, { skin: 'soldier4' }], o)); }
// a base car's own mind: go after zombies close to its base, come back when the area is clear
function baseCarBrain(c, dt) {
  if (c.st === 'wreck' || c.st === 'home') return;
  if ((c.think = (c.think || 0) - dt) > 0) return; c.think = 1;
  const o = c.o, cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
  let best = null, bd = 800;
  for (const z of g.zombies) { if (z.hp <= 0 || z.type === 'nest') continue; const d = Math.hypot(z.x - cx, z.y - cy); if (d < bd && !inHome(c, z.x, z.y)) { bd = d; best = z; } }
  if (best && c.hp > carMax() * 0.5) { if (c.st === 'park' || Math.hypot(best.x - c.tx, best.y - c.ty) > 250) { c.st = 'go'; c.tx = best.x; c.ty = best.y; c.path = carRoute(c, best.x, best.y); } c.idle = 0; }
  else if (c.st === 'patrol' && (c.idle = (c.idle || 0) + 1) > 4) { const H = homeOf(c); c.st = 'home'; c.path = carRoute(c, H.x, H.y); }
}
function updateCar(dt) {
  if (!g.car && roomOn('garage')) carBuy();
  if (g.car) updateOneCar(g.car, dt);
  for (const o of g.obs) if (o.home && o.heroOn && !(g.bcars || []).some(c => c.o === o)) addBaseCar(o);
  for (const c of g.bcars || []) { if (!g.obs.includes(c.o)) continue; baseCarBrain(c, dt); updateOneCar(c, dt); }
}
function updateOneCar(c, dt) {
  if (c.st === 'wreck') { c.cd -= dt; if (c.cd <= 0) { const H = homeOf(c); Object.assign(c, { x: H.x, y: H.y, st: 'park', hp: carMax() }); g.texts.push({ x: H.x, y: H.y - 60, text: '🚙 Repaired', t: 0 }); } return; }
  if (c.st === 'park') { const H = homeOf(c); c.x = H.x; c.y = H.y; c.hp = Math.min(carMax(), c.hp + 40 * dt);
    if (c.route && c.resume && c.hp >= carMax() * 0.95) { c.st = 'run'; c.path = carRoute(c, c.route[c.ri][0], c.route[c.ri][1]); } }
  carPatrol(c, dt);
  // drive along the path; at the target, patrol a loop around it
  if (c.st !== 'park') {
    if (!c.path.length) {
      if (c.st === 'home') { c.st = 'park'; c.ang = -1.57; }
      else if (c.st === 'run') { c.st = 'check'; c.wait = CAR_CHECK; }
      else if (c.st === 'check' || c.st === 'fight') {}
      else { c.st = 'patrol'; c.loop = ((c.loop || 0) + 1) % 4; const a = c.loop * 1.571 + 0.785; c.path = carRoute(c, c.tx + Math.cos(a) * 170, c.ty + Math.sin(a) * 110); }
    }
    const t = c.st === 'check' || c.st === 'fight' ? null : c.path[0];
    if (t) {
      const dx = t[0] - c.x, dy = t[1] - c.y, d = Math.hypot(dx, dy), sp = c.st === 'patrol' ? 170 : c.st === 'run' ? 230 : 300;
      if (d < 12) c.path.shift();
      else { const want = Math.atan2(dy, dx); let da = want - c.ang; while (da > Math.PI) da -= 6.283; while (da < -Math.PI) da += 6.283; c.ang += da * Math.min(1, dt * 7); const k = Math.min(1, sp * dt / d); c.x += dx * k; c.y += dy * k; collideWalls(c, 24, false); }
      // walls change: work the route out again now and then
      if ((c.rtT = (c.rtT || 0) - dt) <= 0 && c.path.length) { c.rtT = 2; const e = c.path[c.path.length - 1]; c.path = carRoute(c, e[0], e[1]); }
    }
  }
  // zombies that reach it hurt it; it runs small ones over
  for (const z of g.zombies) {
    if (z.hp <= 0 || z.type === 'nest') continue;
    const d = Math.hypot(z.x - c.x, z.y - c.y);
    if (d < 34 + z.r) { c.hp -= (z.dmg || 8) * 0.7 * dt; if (c.st !== 'park' && z.type !== 'boss' && z.type !== 'brute') hurtZombie(z, 40 * dt, c); }
  }
  if (c.hp <= 0) { for (const q of c.crew) { q.out = false; q.hp = crewMax(q) * 0.3; } c.st = 'wreck'; c.cd = CAR_REBUILD; boom(c.x, c.y, 120); sfx('boom'); if (!c.o) g.banner = { text: '🚙 PATROL CAR DESTROYED', t: 0, col: '#ff7a3a', sub: 'BACK AT THE BASE IN ' + CAR_REBUILD + 's' }; return; }
  if (c.st !== 'park' && c.hp < carMax() * 0.25 && c.st !== 'home') { const H = homeOf(c); c.st = 'home'; c.path = carRoute(c, H.x, H.y);  if (!c.o) g.texts.push({ x: c.x, y: c.y - 60, text: '🚙 Coming back to fix up', t: 0 }); }
  updateCrew(c, dt);
  // roof gun
  const z = nearestZombie(c, 300);
  const want = z ? Math.atan2(z.y - c.y, z.x - c.x) : c.ang; let da = want - c.gang; while (da > Math.PI) da -= 6.283; while (da < -Math.PI) da += 6.283; c.gang += da * Math.min(1, dt * 9);
  c.gun -= dt;
  if (z && c.gun <= 0) { c.gun = 0.12; shoot(null, c.x + Math.cos(c.gang) * 26, c.y - 22 + Math.sin(c.gang) * 14, z, 3.5 + g.wave * 0.5, '#ffe08a'); }
}
function carPatrol(c, dt) {
  if (!c.route) return;
  if (c.st === 'run') {           // contact: stop and fight it out
    if ((c.look = (c.look || 0) - dt) <= 0) { c.look = 0.3; const z = nearestZombie(c, 240); if (z && z.type !== 'nest') { c.st = 'fight'; c.calm = 0; } }
  } else if (c.st === 'fight') {   // all clear for a moment: drive on along the route
    c.calm = nearestZombie(c, 330) ? 0 : c.calm + dt;
    if (c.calm > 1.5) c.st = c.path.length ? 'run' : 'check', c.wait = c.wait || 1;
  } else if (c.st === 'check') {   // at a checkpoint: look around, then on to the next one
    if (nearestZombie(c, 330)) { c.wait = Math.max(c.wait, 1.5); }
    if ((c.wait -= dt) > 0 || c.route.length < 2) return;
    const n = c.route.length;
    if (c.rmode === 'loop') c.ri = (c.ri + 1) % n;
    else { if (c.ri + c.rd >= n || c.ri + c.rd < 0) c.rd = -c.rd; c.ri += c.rd; }
    c.st = 'run'; c.path = carRoute(c, c.route[c.ri][0], c.route[c.ri][1]);
  }
}
// the crew: a hero and two soldiers ride along, jump out to fight while it patrols, and get back in when it drives on
const crewMax = q => (q.hero ? 6 : 2) * soldierMax();
function updateCrew(c, dt) {
  for (const q of c.crew) {
    if (q.hp === 1 && !q.init) { q.hp = crewMax(q); q.init = 1; }
    const fight = (c.st === 'patrol' || c.st === 'check' || c.st === 'fight') && q.hp > crewMax(q) * 0.2;
    if (!q.out) { q.x = c.x; q.y = c.y; if (c.st === 'park') q.hp = Math.min(crewMax(q), q.hp + crewMax(q) * 0.2 * dt); if (fight) { q.out = true; q.ox = rand(-70, 70); q.oy = rand(30, 70) * (q.i % 2 ? 1 : -1); } continue; }
    // on foot: hold a spot near the car, or run back to it
    const tx = fight ? c.x + q.ox : c.x, ty = fight ? c.y + q.oy : c.y, dx = tx - q.x, dy = ty - q.y, d = Math.hypot(dx, dy);
    if (d > 6) { const mv = walkTo(q, tx, ty, fight ? 150 : 260, dt, 12); if (mv != null) { q.walk += dt * 8; q.ang = mv; } }
    if (!fight && d < 20) { q.out = false; continue; }
    for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && Math.hypot(z.x - q.x, z.y - q.y) < 26 + z.r) q.hp -= (z.dmg || 8) * dt;
    q.cd -= dt;
    const z = nearestZombie(q, q.hero ? 300 : 240);
    if (z) { q.ang = Math.atan2(z.y - q.y, z.x - q.x); if (q.cd <= 0) { q.cd = q.hero ? 0.25 : 0.4; shoot(null, q.x + Math.cos(q.ang) * 18, q.y - 24, z, (q.hero ? 9 : 5) + g.wave * (q.hero ? 1.2 : 0.7), q.hero ? '#ffd24a' : '#ffe08a'); } }
  }
}
function drawCrew(c, cs) {
  for (const q of c.crew) if (q.out) upright(q.y, cs, () => { if (cs === 1) drawChar(q.hero ? 'commander' : 'soldier3', q.x, q.y, q.hero ? 52 : 44, Math.floor(q.walk), q.ang, false, { u: q, gear: q.hero ? 'commander' : null }); if (q.hero) { ctx.font = '900 12px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText('★ PATROL HERO', q.x, q.y - 62); ctx.fillStyle = '#ffd24a'; ctx.fillText('★ PATROL HERO', q.x, q.y - 62); } });
}
function drawCarGround() {
  for (const c of g.bcars || []) if (g.obs.includes(c.o)) parkMark(homeOf(c));
  if (!g.car && g.wave < 2) return;
  parkMark(carHome());
  const c = g.car; if (!c) return;
  const plan = g.carAim ? g.carPlan || [] : null, R = plan || (c.st !== 'wreck' ? c.route : null);
  if (R && R.length) drawRouteLine(R, plan ? g.carMode : c.rmode, plan ? -1 : c.ri, !!plan, 1 / 1);
}
function drawRouteLine(R, mode, cur, planning) {
  ctx.save(); ctx.lineCap = 'round';
  if (R.length > 1) {
    ctx.strokeStyle = planning ? 'rgba(255,210,74,0.9)' : 'rgba(125,255,106,0.55)'; ctx.lineWidth = planning ? 6 : 4; ctx.setLineDash([14, 12]); ctx.lineDashOffset = -g.time * 40;
    ctx.beginPath(); ctx.moveTo(R[0][0], R[0][1]); for (const q of R) ctx.lineTo(q[0], q[1]); if (mode === 'loop' && R.length > 2) ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  }
  R.forEach((q, i) => {
    const on = i === cur; ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(q[0], q[1], 30, 16, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = on ? '#fff' : planning ? '#ffd24a' : '#7dff6a'; ctx.lineWidth = on ? 5 : 3; ctx.beginPath(); ctx.ellipse(q[0], q[1], 30, 16, 0, 0, 6.283); ctx.stroke();
    ctx.fillStyle = '#3a2a1a'; ctx.fillRect(q[0] - 2, q[1] - 46, 4, 46); ctx.fillStyle = planning ? '#ffd24a' : '#5cff6a'; ctx.beginPath(); ctx.moveTo(q[0] + 2, q[1] - 46); ctx.lineTo(q[0] + 30, q[1] - 38); ctx.lineTo(q[0] + 2, q[1] - 30); ctx.fill();
    ctx.fillStyle = '#111'; ctx.font = '900 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), q[0] + 13, q[1] - 38);
  });
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function parkMark(H) {
  ctx.save(); ctx.translate(H.x, H.y);
  ctx.fillStyle = 'rgba(60,64,70,0.55)'; ctx.fillRect(-48, -34, 96, 68); ctx.strokeStyle = '#f2f2f2'; ctx.lineWidth = 4; ctx.setLineDash([10, 8]); ctx.strokeRect(-48, -34, 96, 68); ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.font = '900 34px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('P', 0, 2); ctx.textBaseline = 'alphabetic'; ctx.restore();
}
function drawCar(cs) { if (g.car) drawOneCar(g.car, cs); for (const c of g.bcars || []) if (g.obs.includes(c.o)) drawOneCar(c, cs); }
function drawCarBody(c) {
  if (c.st === 'wreck') { ctx.save(); ctx.fillStyle = 'rgba(20,18,14,0.55)'; ctx.beginPath(); ctx.ellipse(c.x, c.y, 46, 24, 0, 0, 6.283); ctx.fill(); ctx.restore(); return; }
  drawVeh('jeep', c.x, c.y, c.ang, { gun: c.gang, kick: c.gun > 0.06 ? 1 : 0, moving: c.st !== 'park' && c.st !== 'check' && c.st !== 'fight' });
}
function drawOneCar(c, cs) {   // the crew on foot and the health bar; the jeep itself is drawn in depth order
  if (c.st === 'wreck') return;
  drawCrew(c, cs);
  if (c.hp < carMax()) upright(c.y, cs, () => { const f = Math.max(0, c.hp / carMax()); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(c.x - 26, c.y - 76, 52, 7); ctx.fillStyle = f > 0.4 ? '#5cff6a' : '#ff5a4a'; ctx.fillRect(c.x - 25, c.y - 75, 50 * f, 5); });
}
function drawCarBtn() {
  if (!g.car) return;
  const b = carBtn(), c = g.car, out = c && c.st !== 'park' && c.st !== 'wreck';
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 3, 0, 6.283); ctx.fill();
  ctx.fillStyle = g.carAim ? '#ffb02e' : !c ? '#5a5f68' : c.st === 'wreck' ? '#5a5f68' : '#8a7638'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
  if (c && c.st !== 'wreck') { ctx.strokeStyle = c.hp > carMax() * 0.4 ? '#5cff6a' : '#ff5a4a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 1, -Math.PI / 2, -Math.PI / 2 + 6.283 * Math.max(0, c.hp) / carMax()); ctx.stroke(); }
  ctx.font = '26px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; drawVeh('jeep', b.x - 1, b.y + 9, 0.6, { s: 0.5, flat: 1 });
  const lab = g.carAim ? 'ROUTE' : !c ? '🔒 🏠' : c.st === 'wreck' ? Math.ceil(c.cd) + 's' : c.st === 'home' ? 'HOME' : c.st === 'fight' ? 'FIGHT' : c.route ? 'PATROL' : out ? 'MOVE' : 'SEND';
  ctx.font = '900 13px system-ui'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(lab, b.x - b.r - 26, b.y); ctx.fillStyle = '#ffe680'; ctx.fillText(lab, b.x - b.r - 26, b.y);
  if (g.carAim) {
    const P = g.carPlan || [], Bt = planBtns(), btn = (b, col, txt) => { ctx.fillStyle = col; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 14); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.font = '900 18px system-ui'; ctx.fillText(txt, b.x, b.y + 1); };
    btn(Bt.undo, P.length ? '#6a6f78' : 'rgba(90,95,104,0.6)', '↶ UNDO');
    btn(Bt.go, P.length ? '#2fbf4a' : '#a04040', P.length ? '✔ GO (' + P.length + ')' : '✖ CANCEL');
    if (P.length >= 3) btn(Bt.mode, '#3a6ab0', g.carMode === 'loop' ? '🔁 LOOP 1→' + P.length + '→1' : '↔ BACK & FORTH');
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  }
  if (g.carAim) { ctx.font = '900 22px system-ui'; ctx.lineWidth = 6; const t = !(g.carPlan || []).length ? '🚙 Tap checkpoints for the patrol (up to ' + CAR_PTS + ') · base = come home' : '🚙 Tap more checkpoints, then ✔ GO'; const f = Math.min(1, (W - 20) / ctx.measureText(t).width); ctx.save(); ctx.translate(W / 2, 200); ctx.scale(f, f); ctx.strokeText(t, 0, 0); ctx.fillStyle = '#ffd24a'; ctx.fillText(t, 0, 0); ctx.restore(); }
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function drawHeliBtn() {
  if (!roomOn('hangar')) return;
  const b = heliBtn(), h = g.heli, cd = h && h.st === 'pad' ? h.cd : 0, out = h && h.st !== 'pad', ready = !out && cd <= 0 && g.coins >= HELI_COST;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 4, 0, 6.283); ctx.fill();
  ctx.fillStyle = g.heliAim ? '#ffb02e' : out ? '#3f7a32' : ready ? '#4b6a2a' : '#5a5f68'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
  if (ready || g.heliAim) { ctx.strokeStyle = 'rgba(255,220,80,' + (0.5 + 0.5 * Math.sin(g.time * 6)) + ')'; ctx.lineWidth = 4; ctx.stroke(); }
  if (out) { ctx.strokeStyle = '#ffb02e'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 1, -Math.PI / 2, -Math.PI / 2 + 6.283 * Math.max(0, h.fuel) / heliFuel()); ctx.stroke(); }
  if (cd > 0) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.arc(b.x, b.y, b.r, -Math.PI / 2, -Math.PI / 2 + 6.283 * cd / HELI_REFUEL); ctx.closePath(); ctx.fill(); }
  ctx.font = '28px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; { vehFrame('heli_body', 1, b.x + 2, b.y + 14, 0.42); vehFrame('heli_rotor', 1, b.x, b.y + 13, 0.42); }
  ctx.font = '900 15px system-ui'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  const lab = g.heliAim ? 'TAP MAP' : out ? (h.st === 'back' ? 'RETURNING' : 'MOVE') : cd > 0 ? 'FUEL ' + Math.ceil(cd) + 's' : '● ' + HELI_COST;
  ctx.strokeText(lab, b.x, b.y + b.r + 14); ctx.fillStyle = !out && cd <= 0 && g.coins < HELI_COST ? '#ff8a80' : '#ffe680'; ctx.fillText(lab, b.x, b.y + b.r + 14);
  if (g.heliAim) { ctx.font = '900 22px system-ui'; ctx.lineWidth = 6; const ht = g.heliMode === 'atk' ? '💥 Tap the spot to blast' : '🛡 Tap the spot to guard'; ctx.strokeText(ht, W / 2, 120); ctx.fillStyle = '#ffd24a'; ctx.fillText(ht, W / 2, 120); }
  if (g.heliAim || out) { const m = heliModeBtn(), atk = g.heliMode === 'atk'; ctx.fillStyle = atk ? '#a8322a' : '#2a5ea8'; ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, 6.283); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '22px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(atk ? '💥' : '🛡', m.x, m.y - 4); ctx.font = '900 11px system-ui'; ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(atk ? 'ATTACK' : 'GUARD', m.x, m.y + m.r + 8); ctx.fillText(atk ? 'ATTACK' : 'GUARD', m.x, m.y + m.r + 8); }
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function airstrike() {
  if (g.wave < 2 || (g.strikeT || 0) > 0 || g.coins < strikeCost()) { sfx('hit'); return false; }
  // aim at the thickest part of the horde
  let best = null, bn = -1;
  for (const z of g.zombies.slice(0, 120)) { let n = 0; for (const o of g.zombies) if (Math.abs(o.x - z.x) < 160 && Math.abs(o.y - z.y) < 160) n++; if (n > bn) { bn = n; best = z; } }
  if (!best) { sfx('hit'); return false; }
  g.coins -= strikeCost(); g.strikes = (g.strikes || 0) + 1; g.strikeT = STRIKE_CD;
  const a = rand(0, Math.PI), dx = Math.cos(a), dy = Math.sin(a);
  g.plane = { x0: best.x - dx * 1400, y0: best.y - dy * 1400, dx, dy, t: 0 };
  for (let i = -4; i <= 4; i++) g.bombs.push({ x: best.x + dx * i * 85 + rand(-15, 15), y: best.y + dy * i * 85 + rand(-15, 15), t: -(1.55 + (i + 4) * 0.09) });
  g.banner = { text: '✈ AIRSTRIKE! ✈', t: 0, col: '#ffd24a' }; sfx('missile');
  return true;
}
function updateStrike(dt) {
  updateCar(dt); updateHeli(dt);
  g.strikeT = Math.max(0, (g.strikeT || 0) - dt);
  if (g.plane) { g.plane.t += dt; if (g.plane.t > 3.5) g.plane = null; }
  for (const b of g.bombs) {
    b.t += dt;
    if (b.t >= 0 && !b.done) {
      b.done = true; boom(b.x, b.y, 170); sfx('boom'); g.shake = Math.max(g.shake, 0.35); buzz(25);
      for (const z of g.zombies) if (Math.hypot(z.x - b.x, z.y - b.y) < 120) hurtZombie(z, 40 + g.wave * 8, { x: b.x, y: b.y });
      g.decals.push({ x: b.x, y: b.y, s: 1.6, a: rand(0, 6.28), im: 'splat2' });
    }
  }
  g.bombs = g.bombs.filter(b => !b.done);
}
function drawPlane() {
  const p = g.plane; if (!p) return;
  const x = p.x0 + p.dx * p.t * 800, y = p.y0 + p.dy * p.t * 800, a = Math.atan2(p.dy, p.dx);
  const cs = window.R3D && R3D.ok ? R3D.cos : 1;
  if (!flat3d()) upright(y, cs, () => { ctx.save(); ctx.translate(x + 70, y + 60); ctx.scale(1, 0.75); ctx.rotate(a); ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(0, 0, 80, 34, 0, 0, 6.283); ctx.fill(); ctx.restore(); vehFrame('jet_body', dirOf(a, 16), x, y - 140, 1.35); });
}
const speedBtn = () => ({ x: W - 44, y: 100, r: 25 });
function drawSpeedBtn() {
  const b = speedBtn();
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 3, 0, 6.283); ctx.fill();
  ctx.fillStyle = g.fast ? '#2fbf4a' : '#5a5f68'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '900 18px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(g.fast ? '×2' : '×1', b.x, b.y + 1);
  ctx.restore();
}
function drawStrikeBtn() {
  drawSpeedBtn(); drawShelterBtn(); drawCarryHUD(); if (g.pick) return; drawHeliBtn(); drawCarBtn(); drawFortBtn(); drawFortMenu(); drawOrdHUD();
  if (g.wave < 2) return;
  const b = strikeBtn(), cd = g.strikeT || 0, cost = strikeCost(), ready = cd <= 0 && g.coins >= cost;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 4, 0, 6.283); ctx.fill();
  ctx.fillStyle = ready ? '#e8322e' : '#5a5f68'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
  if (ready) { ctx.strokeStyle = 'rgba(255,220,80,' + (0.5 + 0.5 * Math.sin(g.time * 6)) + ')'; ctx.lineWidth = 4; ctx.stroke(); }
  if (cd > 0) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.arc(b.x, b.y, b.r, -Math.PI / 2, -Math.PI / 2 + 6.283 * cd / STRIKE_CD); ctx.closePath(); ctx.fill(); }
  ctx.font = '30px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText('✈', b.x, b.y - 4);
  ctx.font = '900 15px system-ui'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  const lab = cd > 0 ? Math.ceil(cd) + 's' : '● ' + cost; ctx.strokeText(lab, b.x, b.y + b.r + 14); ctx.fillStyle = g.coins >= cost ? '#ffe680' : '#ff8a80'; ctx.fillText(lab, b.x, b.y + b.r + 14);
  ctx.restore();
}
// an exploder reaches its target: a big blast that tears into walls, gates, towers and anyone near
function explode(z, target) {
  const dmg = (90 + g.wave * 12) * soften(target, z.wall, z.gate);
  if (target === g.hero) { g.hero.hp -= 40; if (g.hero.hp <= 0) heroDown(); }
  else if (z.gate && target === g.gates[z.gate]) { target.hp -= dmg; if (target.hp <= 0) gateBroken(z.gate); }
  else if (z.wall && target === g.wallHp[z.wall]) { target.hp -= dmg; if (target.hp <= 0) wallBroken(z.wall); }
  else if (target.kind === 'tower' || target.kind === 'post') { target.hp -= dmg; if (target.hp <= 0) towerBroken(target); }
  else if (target === g.hq) { g.hq.hp -= dmg * 0.2; if (g.hq.hp <= 0) gameOver(); }
  else if (target.hp != null) { target.hp = 0; target.respawnT = 7; }
  z.blown = true; killZombie(z);
}
function updateGlobs(dt) {
  for (const b of g.globs) {
    b.t += dt;
    if (b.t >= b.dur && !b.done) {
      b.done = true; g.fx.push({ k: 'acid', x: b.tx, y: b.ty, t: 0, life: 0.6 });
      const tgt = b.wall ? g.wallHp[b.wall] : b.gate ? g.gates[b.gate] : null;
      if (tgt && tgt.hp > 0) { tgt.hp -= b.dmg * soften(tgt, b.wall, b.gate); tgt.hitT = 0.12; if (tgt.hp <= 0) { if (b.wall) wallBroken(b.wall); else gateBroken(b.gate); } }
    }
  }
  g.globs = g.globs.filter(b => !b.done);
}
function drawFwdGround() {
  for (const o of links()) {
    const P = o.link.pts, w = LINK_D - LINK_T / 2;
    ctx.fillStyle = 'rgba(154,160,166,0.82)';
    for (let i = 0; i < P.length - 1; i++) { const R = legRect(P[i], P[i + 1], w); ctx.fillRect(R.x0, R.y0, R.x1 - R.x0, R.y1 - R.y0); }
    ctx.save(); ctx.strokeStyle = 'rgba(255,204,51,0.45)'; ctx.lineWidth = 4; ctx.setLineDash([16, 12]); ctx.beginPath(); ctx.moveTo(P[0][0], P[0][1]); for (const q of P.slice(1)) ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.restore();
  }
  for (const o of g.obs) {
    ctx.fillStyle = 'rgba(154,160,166,0.82)'; ctx.fillRect(o.x0, o.y0, o.x1 - o.x0, o.y1 - o.y0);
    ctx.strokeStyle = 'rgba(60,64,70,0.35)'; ctx.lineWidth = 1.5;
    for (let y = o.y0; y < o.y1; y += 50) for (let x = o.x0; x < o.x1; x += 50) ctx.strokeRect(x + 0.5, y + 0.5, Math.min(49, o.x1 - x - 1), Math.min(49, o.y1 - y - 1));
    // the supply line: main base -> posts -> outpost
    if (inNet(o)) continue;
    const pts = [[o.anchor[0], o.anchor[1] - 20], ...o.postPads.map(q => { const s = g.structs.find(t => t.sid === q.id); return [(s || q).x, (s || q).y - 70]; }), o.end];
    ctx.save(); ctx.lineWidth = 4;
    for (let i = 0; i < pts.length - 1; i++) {
      const live = o.on; ctx.strokeStyle = live ? 'rgba(90,230,255,0.8)' : 'rgba(255,70,60,0.6)'; ctx.setLineDash(live ? [] : [10, 8]);
      ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.quadraticCurveTo((pts[i][0] + pts[i + 1][0]) / 2 + 6, (pts[i][1] + pts[i + 1][1]) / 2 + 22, pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
      if (live) { const k = (g.time * 0.8 + i * 0.3) % 1; ctx.fillStyle = '#d8faff'; ctx.beginPath(); ctx.arc(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k + Math.sin(k * Math.PI) * 11, 4, 0, 6.283); ctx.fill(); }
    }
    ctx.restore();
  }
  // standing near a link pad shows the corridor it would build
  for (const p of currentPads()) if (p.kind === 'oblink' && Math.hypot(p.x - g.hero.x, p.y - g.hero.y) < 140) {
    const P = p.plan.pts; ctx.save(); ctx.fillStyle = 'rgba(125,255,106,0.16)'; ctx.strokeStyle = 'rgba(125,255,106,0.9)'; ctx.lineWidth = 4; ctx.setLineDash([16, 10]); ctx.lineDashOffset = -g.time * 40;
    for (let i = 0; i < P.length - 1; i++) { const R = legRect(P[i], P[i + 1], LINK_D); ctx.fillRect(R.x0, R.y0, R.x1 - R.x0, R.y1 - R.y0); ctx.strokeRect(R.x0, R.y0, R.x1 - R.x0, R.y1 - R.y0); }
    ctx.restore();
  }
  drawCarryGround();
}
function drawPost(s) {
  if (s.broken) { drawRubble(s.x - 22, s.y - 12, 44, 12); return; }
  if (VEHS.spost_body) { const q = easeBack(Math.min(1, (s.pop || 0) / 0.45)), sx = s.x + (s.hitT > 0 ? Math.sin(g.time * 60) * 2 : 0); ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(s.x + 6, s.y + 2, 30, 15, 0, 0, 6.283); ctx.fill(); vehFrame('spost_body', 0, sx, s.y - 6, q); const on = (obOf(s.ob) || {}).on, n = 0.5 + 0.5 * Math.sin(g.time * 6); ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(sx, s.y - 6 - 104 * 0.82 * q, 9 + n * 4, on ? 'rgba(120,255,140,0.4)' : 'rgba(255,80,60,0.5)'); ctx.restore(); circle(sx, s.y - 6 - 104 * 0.82 * q, 4.5, on ? '#a8ffb4' : '#ff5a48'); return; }
  const sh = s.hitT > 0 ? Math.sin(g.time * 60) * 2 : 0, p = easeBack((s.pop || 0) / 0.45);
  ctx.save(); ctx.translate(s.x + sh, s.y); ctx.scale(p, p);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(3, 2, 26, 10, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#3b414c'; ctx.fillRect(-16, -12, 32, 12); ctx.fillStyle = '#6b7380'; ctx.fillRect(-5, -78, 10, 68);
  ctx.fillStyle = '#4a515c'; ctx.fillRect(-18, -80, 36, 8);
  ctx.fillStyle = (obOf(s.ob) || {}).on ? '#5ae6ff' : '#ff4a3a'; ctx.beginPath(); ctx.arc(0, -86, 6 + Math.sin(g.time * 6) * 1.5, 0, 6.283); ctx.fill();
  ctx.restore();
}
function drawGlobs() {
  for (const b of g.globs) {
    const k = Math.min(1, b.t / b.dur), x = b.x0 + (b.tx - b.x0) * k, y = b.y0 + (b.ty - b.y0) * k - Math.sin(k * Math.PI) * 70;
    ctx.fillStyle = '#b6ff3a'; ctx.strokeStyle = '#3f6a00'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 7, 0, 6.283); ctx.fill(); ctx.stroke();
  }
}
function boom(x, y, r) {
  g.fx.push({ k: 'boom', x, y, t: 0, life: 0.9, r, v: Math.random() < 0.5 ? 1 : 2 });
  for (const z of g.zombies) if (Math.hypot(z.x - x, z.y - y) < r * 0.5) z.slow = 0.3;
}
function updateMissiles(dt) {
  for (const m of g.missiles) {
    if (m.lob) {
      m.t += dt; const k = Math.min(1, m.t / m.dur);
      m.x = m.x0 + (m.tx - m.x0) * k; m.gy = m.y0 + (m.ty - m.y0) * k; m.y = m.gy - Math.sin(Math.PI * k) * m.hgt;
      if (k >= 1) {
        m.done = true; boom(m.tx, m.ty, m.splash * 1.5); sfx('boom');
        for (const z of g.zombies) if (Math.hypot(z.x - m.tx, z.y - m.ty) < m.splash) hurtZombie(z, m.dmg, { x: m.tx, y: m.ty - 10 });
      }
      continue;
    }
    if (m.z && m.z.hp > 0) { m.tx = m.z.x; m.ty = m.z.y - 20; }
    const dx = m.tx - m.x, dy = m.ty - m.y, d = Math.hypot(dx, dy), sp = 520;
    m.ang = Math.atan2(dy, dx);
    if (d < sp * dt + 4) {
      m.done = true; g.fx.push({ k: 'boom', x: m.tx, y: m.ty + 20, t: 0, life: 0.8, r: m.splash * 1.4, v: 1 }); sfx('boom');
      for (const z of g.zombies) if (Math.hypot(z.x - m.tx, z.y - (m.ty + 20)) < m.splash) hurtZombie(z, m.dmg, { x: m.tx, y: m.ty });
    } else { m.x += dx / d * sp * dt; m.y += dy / d * sp * dt; }
  }
  g.missiles = g.missiles.filter(m => !m.done);
}

// ---------- coins on the floor ----------
function updateCoins(dt) {
  const h = g.hero, S0 = stoneOf(), Stn = S0 && S0.hp > 0 ? S0 : null;
  for (const c of g.coins_) {
    c.t += dt;
    if (!c.fly) {
      if (c.z > 0 || c.vz > 0) { const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt; if (SECTIONS.some(q => g.walls.has(q.id) && secLive(q) && segHitsRect(c.x, c.y, nx, ny, q, 4))) { c.vx = -c.vx * 0.5; c.vy = -c.vy * 0.5; } else { c.x = nx; c.y = ny; } c.vz -= 700 * dt; c.z += c.vz * dt; if (c.z <= 0) { c.z = 0; c.vz = c.vz < -90 ? -c.vz * 0.35 : 0; c.vx *= 0.5; c.vy *= 0.5; } }
      if (!h.dead && c.t > 0.35 && (Math.hypot(c.x - h.x, c.y - h.y) < 130 || c.t > 12)) { c.fly = true; c.sp = 120; }
      else if (ltOn() && g.lt.hp > 0 && c.t > 0.35 && Math.hypot(c.x - g.lt.x, c.y - g.lt.y) < 150) { c.fly = true; c.by = 'lt'; c.sp = 120; }
      else if (Stn && c.t > 0.35 && Math.hypot(c.x - Stn.x, c.y - Stn.y) < 150) { c.fly = true; c.by = 'st'; c.sp = 120; }
    } else if (!h.dead || c.t > 12 || c.by) {
      const Lt = c.by === 'st' ? Stn : c.by || c.toLt ? g.lt && g.lt.hp > 0 ? g.lt : null : null;
      if (Lt) { const dx = Lt.x - c.x, dy = Lt.y - 30 - c.y, d = Math.hypot(dx, dy); c.sp += 1400 * dt; c.z = Math.max(0, c.z - 60 * dt); if (d < c.sp * dt + 8) { c.got = true; if (c.by === 'st') { g.coins += c.val; g.wavePick = (g.wavePick || 0) + c.val; g.bump = 0.1; sfx('coin'); } else ltBank(c.val); } else { c.x += dx / d * c.sp * dt; c.y += dy / d * c.sp * dt; } continue; }
      const tx = h.dead ? HQ.x : h.x, ty = h.dead ? HQ.y : h.y - 30;
      const dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy);
      c.sp += 1400 * dt; c.z = Math.max(0, c.z - 60 * dt);
      if (d < c.sp * dt + 8) { c.got = true; g.coins += c.val; g.wavePick = (g.wavePick || 0) + c.val; g.bump = 0.15; sfx('coin'); }
      else { c.x += dx / d * c.sp * dt; c.y += dy / d * c.sp * dt; }
    }
  }
  g.coins_ = g.coins_.filter(c => !c.got);
}

// ---------- build pads ----------
// a build spot unlocks once a road the horde has used runs past it
function spotOpen(q) { if (g.infect.length && infected(q)) return false; if (g.obs.some(o => q.x > o.x0 - 40 && q.x < o.x1 + 40 && q.y > o.y0 - 40 && q.y < o.y1 + 40)) return false; return EDGES.some(e => g.openEdges.has(e.i) && segDist(q.x, q.y, e.pts) < 260); }
function segDist(x, y, P) {
  let best = 1e9;
  for (let i = 0; i < P.length - 1; i++) { const [ax, ay] = P[i], [bx, by] = P[i + 1], dx = bx - ax, dy = by - ay; const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1); best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t)); }
  return best;
}
function stepCost(base, lvl) { return Math.round(base * (0.9 + 0.8 * lvl) / 5) * 5; }
function currentPads() {
  const out = [];
  for (const gid in g.gates) if (g.gates[gid].hp <= 0 && !GATES[gid].fwd && !linkOpen(gid)) out.push({ id: 'repair' + gid + g.wave, kind: 'repair', gid, x: GATES[gid].pad[0], y: GATES[gid].pad[1], cost: 20 + 5 * g.wave, name: 'Rebuild Gate' });
  for (const id of g.wallLost) if (secLive(SEC[id]) && !SEC[id].fwd) out.push({ id: 'rewall' + id + g.wave, kind: 'rewall', wid: id, x: SEC[id].pad[0], y: SEC[id].pad[1], cost: 10 + 3 * g.wave, name: 'Rebuild Wall' });
  for (const s of g.structs) if (s.broken) out.push({ id: 'fix' + s.id + g.wave, kind: 'fixtower', s, x: s.x, y: s.y + 58, cost: Math.round(s.base * 0.35 / 5) * 5 + 10, name: s.kind === 'post' ? 'Repair Post' : s.kind === 'bhq' ? 'Rebuild HQ' : 'Repair Tower' });
  // the forward base opens up once the main base has its first big guns
  if (g.expanded && g.areas.size > 1 && fwdOf('main') < Math.min(OB_MAX, roomLvl('command')) && !(g.carry && g.carry.kind === 'ob')) out.push({ id: 'obkit' + fwdOf('main'), kind: 'obkit', parent: 'main', ...mpo(790, 1965), cost: obCost(), name: 'Forward Base ' + (fwdOf('main') + 1) + '/' + OB_MAX });
  if (!(g.carry && g.carry.kind === 'ob')) for (const H of liveBases()) if (fwdOf(H.id) < HOME_FWD) out.push({ id: 'obkit' + H.id + fwdOf(H.id), kind: 'obkit', parent: H.id, x: Math.round((H.x0 + H.x1) / 2 - 170), y: Math.round((H.y0 + H.y1) / 2 + 10), cost: obCost(), name: 'Forward Base ' + (fwdOf(H.id) + 1) + '/' + HOME_FWD });
  for (const st of SITES) if (g.areas.has(st.area.id) && !baseOf(st.area)) out.push({ id: 'site' + st.area.id, kind: 'site', area: st.area, x: st.x, y: st.y, cost: st.cost, name: 'Found ' + st.area.name + ' Base' });
  for (const o of g.obs) { if (!inNet(o)) out.push(...o.postPads.filter(q => !g.done.has(q.id))); { const L = o.pads.filter(q => !g.done.has(q.id)), sq = L.find(q => q.kind === 'fsquad'); out.push(...(sq ? [sq, ...L.filter(q => q !== sq).slice(0, 1)] : L.slice(0, 2))); }   // the squad pad comes first
    if (o.lvl < 3 && o.pads.every(q => g.done.has(q.id))) out.push({ id: o.id + 'up' + (o.lvl + 1), kind: 'obup', ob: o.id, x: (o.x0 + o.x1) / 2, y: (o.y0 + o.y1) / 2 + 8, cost: obUpCost(o), name: 'Upgrade Base ' + '★'.repeat(o.lvl + 1) }); }
  const next = STEPS.filter(q => !g.done.has(q.id) && (!q.route || g.routes.includes(q.route)) && (!q.id.match(/^(wL3|wR3|barracks2|t7|t8)$/) || g.expanded)).slice(0, 2);
  out.push(...next);
  if (!next.length) {
    // after the build order: upgrade whatever is weakest
    let best = null;
    for (const s of g.structs) if (s.kind === 'tower' && !s.broken && s.lvl < 3 && (!best || s.lvl < best.lvl || (s.lvl === best.lvl && s.base < best.base))) best = s;
    if (best) out.push({ id: best.id + 'L' + (best.lvl + 1), kind: 'up', s: best, x: best.x, y: best.y + 58, cost: stepCost(best.base, best.lvl), name: 'Upgrade' });
  }
  // more soldiers can be hired as soon as the first squad is in
  if (g.squadLvl && g.squadLvl < 4) out.push({ id: 'squadL' + (g.squadLvl + 1), kind: 'squadup', ...mpo(770, 2140), cost: 60 + 50 * g.squadLvl, name: '+2 Soldiers' });
  if (g.done.size >= 4) for (const q of SPOTS) if (!g.done.has(q.id) && spotOpen(q)) out.push(q);
  if (g.table && g.hero.gun < GUNS.length - 1) { const n = g.hero.gun + 1; out.push({ id: 'gun' + n, kind: 'weapon', x: TABLE_POS.x, y: TABLE_POS.y + 55, cost: GUNS[n].cost, name: GUNS[n].name }); }
  return out;
}
function updatePads(dt) {
  const h = g.hero; g.payT -= dt;
  if (h.dead) return;
  for (const p of currentPads()) {
    if (Math.abs(h.x - p.x) > 38 || Math.abs(h.y - p.y) > 38) continue;
    const paid = g.paid[p.id] || 0, left = p.cost - paid;
    if (g.coins <= 0 || g.payT > 0) return;
    g.payT = 0.045;
    const chunk = Math.min(left, g.coins, Math.max(1, Math.ceil(p.cost / 26)));
    g.coins -= chunk; g.paid[p.id] = paid + chunk;
    g.arcs.push({ x0: h.x, y0: h.y - 40, x1: p.x, y1: p.y, t: 0, dur: 0.32 });
    sfx('pay');
    if (g.paid[p.id] >= p.cost) complete(p);
    return;
  }
}
function raiseWall(id) {
  const q = SEC[id]; g.walls.add(id); g.wallPop[id] = 0; g.wallHp[id] = { hp: wallMax(id), max: wallMax(id), hitT: 0 };
  for (let i = 0; i < 6; i++) g.fx.push({ k: 'dust', x: q.x + rand(0, q.w), y: q.y + q.h + rand(-6, 6), t: 0, life: 0.7 });
}
const newGate = () => ({ hp: g.electric ? 650 : 300, max: g.electric ? 650 : 300, electric: g.electric, cd: 0, hitT: 0, pop: 0 });
function addStruct(o) {
  const s = Object.assign({ id: 's' + g.structs.length, lvl: 1, cd: 0, ang: Math.PI / 2, pop: 0, fireT: 9 }, o);
  g.structs.push(s); return s;
}
function complete(p) {
  g.built++;
  let px = p.x, py = p.y;
  if (p.kind === 'tower') addStruct({ kind: 'tower', type: p.type, x: p.x, y: p.y, base: p.cost, hp: 160, max: 160, ob: p.ob || null });
  else if (p.kind === 'post') addStruct({ kind: 'post', sid: p.id, ob: p.ob, x: p.x, y: p.y, base: p.cost, hp: 140, max: 140 });
  else if (p.kind === 'oblink') { const o = obOf(p.ob), pl = planLink(o, p.k); if (pl) { joinBase(o, pl); refreshNet(); g.banner = { text: 'BASES LINKED!', t: 0, col: '#7dff6a', sub: 'WALLS +' + Math.round((netMul() - 1) * 100) + '% · LINKED BASE: +2 SOLDIERS, SOLDIERS +30%, TOWERS +25%' }; for (const q of g.obs) q._lp = null; } else g.coins += p.cost; }
  else if (p.kind === 'obup') { upgradeOutpost(obOf(p.ob)); px = p.x; py = p.y; }
  else if (p.kind === 'site') foundBase(p.area);
  else if (p.kind === 'trench') { g.carry = { kind: 'trench', cost: p.cost }; g.banner = { text: 'DIG A TRENCH', t: 0, col: '#7dff6a', sub: 'WALK OUT TO A ROAD, THEN TAP PLACE HERE' }; px = g.hero.x; py = g.hero.y; }
  else if (p.kind === 'obkit') { g.carry = { kind: 'ob', cost: p.cost, parent: p.parent || 'main' }; g.banner = { text: 'PLACE YOUR FORWARD BASE', t: 0, col: '#7dff6a', sub: 'WALK ANYWHERE, THEN TAP PLACE HERE' }; px = g.hero.x; py = g.hero.y; }
  else if (p.kind === 'fixtower') { Object.assign(p.s, { broken: false, hp: p.s.max, pop: 0 }); px = p.s.x; py = p.s.y; if (p.s.kind === 'bhq') g.banner = { text: obOf(p.s.ob).n + ' BASE IS BACK!', t: 0, col: '#7dff6a' }; }
  else if (p.kind === 'rewall') { g.wallLost.delete(p.wid); raiseWall(p.wid); const q = SEC[p.wid]; px = q.x + q.w / 2; py = q.y + q.h; }
  else if (p.kind === 'wallup') { g.wallLvl = p.lvl; for (const id of g.walls) { g.wallHp[id] = { hp: wallMax(id), max: wallMax(id), hitT: 0 }; g.wallPop[id] = 0; } g.banner = { text: p.name.toUpperCase() + '!', t: 0, col: '#9fd8ff' }; }
  else if (p.kind === 'expand') expandBase();
  else if (p.kind === 'kennel') { addStruct({ kind: 'kennel', x: p.x, y: p.y }); addDogs(p.x, p.y); g.banner = { text: '🐕 DOG SQUAD!', t: 0, col: '#7dff6a', sub: 'THEY HUNT RUNNERS AND EXPLODERS, EVEN IN THE DARK' }; }
  else if (p.kind === 'squad2') { g.b2 = true; addStruct({ kind: 'barracks', x: p.x, y: p.y }); }
  else if (p.kind === 'gate' || p.kind === 'repair') { const G = GATES[p.gid]; g.gates[p.gid] = newGate(); px = G.x + G.w / 2; py = G.y + G.h; }
  else if (p.kind === 'egate') { g.electric = true; for (const gid in g.gates) if (g.gates[gid].hp > 0) g.gates[gid] = newGate(); }
  else if (p.kind === 'wall') { raiseWall(p.id); const q = SEC[p.id]; px = q.x + q.w / 2; py = q.y + q.h; for (let i = 0; i < 6; i++) g.fx.push({ k: 'dust', x: q.x + rand(0, q.w), y: q.y + q.h + rand(-6, 6), t: 0, life: 0.7 }); }
  else if (p.kind === 'fsquad') { const o = obOf(p.ob); o.squad = true; g.banner = { text: o.home ? 'BASE SQUAD!' : 'FORWARD SQUAD!', t: 0, col: '#7dff6a', sub: '4 SOLDIERS HOLD ' + (o.home ? 'THE ' + o.n + ' BASE' : 'THE FORWARD BASE') }; }
  else if (p.kind === 'squad') { g.squadLvl = 1; addStruct({ kind: 'barracks', x: p.x, y: p.y }); }
  else if (p.kind === 'squadup') g.squadLvl++;
  else if (p.kind === 'table') { g.table = true; addStruct({ kind: 'table', x: TABLE_POS.x, y: TABLE_POS.y }); px = TABLE_POS.x; py = TABLE_POS.y; }
  else if (p.kind === 'weapon') { g.hero.gun++; px = g.hero.x; py = g.hero.y; }
  else if (p.kind === 'up') { p.s.lvl++; p.s.pop = 0; p.s.max += 70; p.s.hp = p.s.max; px = p.s.x; py = p.s.y; }
  if (STEPS.includes(p) || SPOTS.includes(p) || (p.ob && p.kind !== 'oblink')) { g.done.add(p.id); g.step = g.done.size; }
  g.fx.push({ k: 'pillar', x: px, y: py, t: 0, life: 1.1 });
  for (let i = 0; i < 10; i++) g.fx.push({ k: 'spark', x: px, y: py - 30, vx: rand(-160, 160), vy: rand(-260, -60), t: 0, life: rand(0.5, 0.9) });
  g.texts.push({ x: px, y: py - 120, text: p.kind === 'weapon' ? GUNS[g.hero.gun].name + '!' : p.kind === 'up' ? 'Level ' + p.s.lvl + '!' : p.name + '!', t: 0 });
  sfx('build'); buzz(30); g.shake = Math.max(g.shake, 0.15);
}

// ---------- trenches: dug outside the walls across a road; 3 riflemen fight from cover and the ditch slows zombies ----------
const TR_MAX = 4, TR_LEN = 200;
function roadNear(x, y) { let b = null, bd = 1e9; for (let r = 0; r < chevrons.length; r++) { if (!edgeOn(EDGES[r])) continue; for (const c of chevrons[r]) { const d = Math.hypot(c.x - x, c.y - y); if (d < bd) { bd = d; b = c; } } } return b ? { d: bd, a: b.a } : { d: 1e9, a: 0 }; }
const trenchAng = (x, y) => { const r = roadNear(x, y); return r.d < 260 ? r.a + Math.PI / 2 : 0; };
function trenchOk(x, y) {
  if (!openAt(x, y) || x < MX0 + 120 || x > MX1 - 120 || y < MY0 + 120 || y > MY1 - 80) return false;
  if (safeAt(x, y, 120)) return false;                                            // outside the walls
  if ((g.trenches || []).some(t => Math.hypot(t.x - x, t.y - y) < 260)) return false;
  if (g.structs.some(s => Math.hypot(s.x - x, s.y - y) < 120)) return false;
  return true;
}
function digTrench(x, y) {
  const a = trenchAng(x, y), t = { x, y, a, men: [] };
  for (let i = 0; i < 3; i++) t.men.push({ i, x: x + Math.cos(a) * (i - 1) * 60, y: y + Math.sin(a) * (i - 1) * 60, hp: trMax(), cd: rand(0, 0.5), ang: a - Math.PI / 2, rt: 0, skin: 'soldier' + (1 + i % 4) });
  (g.trenches = g.trenches || []).push(t);
  for (let i = 0; i < 12; i++) g.fx.push({ k: 'dust', x: x + rand(-90, 90), y: y + rand(-14, 14), t: 0, life: 0.8 });
  g.fx.push({ k: 'pillar', x, y, t: 0, life: 1.1 }); sfx('build'); buzz(25);
  g.banner = { text: '⛏ TRENCH DUG', t: 0, col: '#7dff6a', sub: '3 RIFLEMEN HOLD IT · ZOMBIES SLOW DOWN CROSSING' };
}
const trMax = () => (40 + 10 * g.wave) * (1 + 0.5 * roomLvl('bunk'));
const inTrench = (t, x, y) => { const dx = x - t.x, dy = y - t.y, u = dx * Math.cos(t.a) + dy * Math.sin(t.a), v = -dx * Math.sin(t.a) + dy * Math.cos(t.a); return Math.abs(u) < TR_LEN / 2 + 10 && Math.abs(v) < 30; };
function updateTrenches(dt) {
  for (const t of g.trenches || []) {
    for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && !z.giant && Math.abs(z.x - t.x) < 140 && Math.abs(z.y - t.y) < 140 && inTrench(t, z.x, z.y)) z.slow = Math.max(z.slow || 0, 0.3);
    for (const m of t.men) {
      if (m.hp <= 0) { if ((m.rt -= dt) <= 0) { m.hp = trMax(); g.texts.push({ x: m.x, y: m.y - 50, text: '+1 rifleman', t: 0 }); } continue; }
      for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && Math.abs(z.x - m.x) < 28 + z.r && Math.abs(z.y - m.y) < 28 + z.r) m.hp -= (z.dmg || 8) * 0.45 * soften(t) * dt;   // cover: they take less
      if (m.hp <= 0) { m.rt = 20; continue; }
      if (g.zombies.length === 0) m.hp = Math.min(trMax(), m.hp + trMax() * 0.2 * dt);
      const z = nearestZombie(m, 320 * watchBoost(m)); m.cd -= dt;
      if (z) { m.ang = Math.atan2(z.y - m.y, z.x - m.x); if (m.cd <= 0) { m.cd = 0.5; shoot(null, m.x + Math.cos(m.ang) * 16, m.y - 18, z, (2.6 + g.wave * 0.6) * (1 + 0.5 * linkPow(t)) * (1 + 0.15 * perk('fire')), '#ffe08a'); } }
    }
  }
}
function drawTrenchGround() {
  for (const t of g.trenches || []) {
    ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(t.a);
    ctx.fillStyle = '#4a3420'; rr(ctx, -TR_LEN / 2, -16, TR_LEN, 32, 12); ctx.fill();
    ctx.fillStyle = '#2e2014'; rr(ctx, -TR_LEN / 2 + 8, -9, TR_LEN - 16, 18, 8); ctx.fill();
    ctx.strokeStyle = '#6a4a2a'; ctx.lineWidth = 2; for (let k = -TR_LEN / 2 + 20; k < TR_LEN / 2; k += 22) { ctx.beginPath(); ctx.moveTo(k, -9); ctx.lineTo(k, 9); ctx.stroke(); }
    ctx.fillStyle = '#b8a070'; ctx.strokeStyle = '#7a6440'; for (let k = -TR_LEN / 2 + 12; k < TR_LEN / 2; k += 24) for (const v of [-20, 20]) { ctx.beginPath(); ctx.ellipse(k, v, 13, 7, 0, 0, 6.283); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
}
function drawTrenchMen(cs) {
  for (const t of g.trenches || []) {
    for (const m of t.men) if (m.hp > 0) upright(m.y, cs, () => { if (cs === 1) drawChar('soldier4', m.x, m.y + 4, 38, 0, m.ang, false, { u: m }); if (m.hp < trMax()) bar(m.x, m.y - 52, 28, 4, m.hp / trMax(), '#5bea4a'); });
  }
}
// ---------- linked forts: trenches, wire, pillboxes, watchtowers and sniper nests close to each other or to a base link up,
// and so do bases joined by a corridor. Everything in the link takes less damage, shoots faster and patches itself up ----------
const LINK_R = 340, LINK_CAP = 0.6;
let FN = { g: null, t: 0, node: new Map(), base: {}, lines: [] };
const gapTo = (b, x, y) => Math.hypot(Math.max(0, b.x0 - x, x - b.x1), Math.max(0, b.y0 - y, y - b.y1));
const baseBoxes = () => [{ id: 'main', x0: C.x0, y0: C.y0, x1: C.x1, y1: g.expanded ? EXP_Y1 : C.y1 }, ...g.obs.filter(o => o.on !== false).map(o => ({ id: o.id, x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1, o }))];
const isFort = s => s.kind === 'tower' && s.fort && !s.broken && !s.carried;
function fortNodes() {
  return [...(g.trenches || []).map(o => ({ o, k: 'trench', x: o.x, y: o.y })), ...(g.wires || []).map(o => ({ o, k: 'wire', x: o.x, y: o.y })), ...g.structs.filter(s => isFort(s) && s.type !== 'light').map(o => ({ o, k: o.type, x: o.x, y: o.y }))];
}
function updateFortNet(dt) {
  if (FN.g === g && (FN.t -= dt) > 0) return;
  const was = FN.g === g ? FN.base.main || 0 : null, F = fortNodes(), B = baseBoxes(), N = F.length, par = [...F, ...B].map((q, i) => i), lines = [], E = [];
  const find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (const c of links()) { const i = B.findIndex(q => q.id === linkFrom(c).id), j = B.findIndex(q => q.id === (c.link.to ? c.link.to.id : 'main')); if (i >= 0 && j >= 0) par[find(N + i)] = find(N + j); }
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) { const d = Math.hypot(F[i].x - F[j].x, F[i].y - F[j].y); if (d <= LINK_R) E.push([d, i, j]); }
    B.forEach((b, j) => { const d = gapTo(b, F[i].x, F[i].y); if (d <= LINK_R) E.push([d, i, N + j]); });
  }
  for (const [, i, j] of E.sort((a, b) => a[0] - b[0])) { const a = find(i), b = find(j); if (a === b) continue; par[a] = b; const q = j < N ? F[j] : { x: clamp(F[i].x, B[j - N].x0, B[j - N].x1), y: clamp(F[i].y, B[j - N].y0, B[j - N].y1) }; lines.push({ x0: F[i].x, y0: F[i].y, x1: q.x, y1: q.y, i, b: j >= N }); }
  const grp = {}; par.forEach((q, i) => { const r = grp[find(i)] = grp[find(i)] || { f: 0, b: 0 }; if (i < N) r.f++; else r.b++; });
  const pow = i => { const r = grp[find(i)]; return r.f + r.b < 2 ? 0 : Math.min(LINK_CAP, 0.08 * (r.b ? r.f : r.f - 1) + 0.1 * Math.max(0, r.b - 1)); };
  FN = { g, t: 1, node: new Map(F.map((q, i) => [q.o, pow(i)])), base: {}, lines }; B.forEach((b, i) => { FN.base[b.id] = pow(N + i); });
  const seen = new Set(); for (const l of lines) { l.p = pow(l.i); const r = find(l.i); l.lab = l.p > 0 && (l.b || !seen.has(r)); seen.add(r); }
  for (const q of F) { const p = FN.node.get(q.o); if (p && q.o.max && q.o.hp > 0) q.o.hp = Math.min(q.o.max, q.o.hp + q.o.max * 0.01); }
  linkDoors(); digClean();
  const now = FN.base.main || 0; if (was != null && now > was + 0.01) g.texts.push({ x: HQ.x, y: HQ.y - 150, text: '🔗 Defences linked: +' + Math.round(now * 100) + '% strength', t: -0.5 });
}
// how strong the link is around something that is being hit
function linkPow(a, wall, gate) {
  if (!a || FN.g !== g) return 0; const at = id => FN.base[id || 'main'] || 0;
  if (FN.node.has(a)) return FN.node.get(a);
  if (a === g.hq) return at('main');
  if (wall && a === g.wallHp[wall]) return at(SEC[wall] && SEC[wall].ob);
  if (gate && a === g.gates[gate]) return at(GATES[gate] && GATES[gate].ob);
  if (a.kind === 'tower' || a.kind === 'bhq') return a.ob ? at(a.ob) : a.x > C.x0 && a.x < C.x1 && a.y > C.y0 && a.y < EXP_Y1 ? at('main') : 0;
  return 0;
}
const soften = (a, wall, gate) => 1 / (1 + linkPow(a, wall, gate));
function drawFortLinks() {
  if (FN.g !== g || !FN.lines.length) return;
  ctx.save(); ctx.lineCap = 'round';
  for (const l of FN.lines) { if (!l.p) continue;
    ctx.setLineDash([]); ctx.strokeStyle = 'rgba(40,28,14,0.55)'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(l.x0, l.y0); ctx.lineTo(l.x1, l.y1); ctx.stroke();
    ctx.setLineDash([14, 12]); ctx.lineDashOffset = -g.time * 14; ctx.strokeStyle = 'rgba(255,210,74,0.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(l.x0, l.y0); ctx.lineTo(l.x1, l.y1); ctx.stroke(); }
  ctx.setLineDash([]); ctx.textAlign = 'center'; ctx.font = '900 16px system-ui'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.fillStyle = '#ffd24a';
  for (const l of FN.lines) if (l.lab) { const t = '🔗 +' + Math.round(l.p * 100) + '%', x = (l.x0 + l.x1) / 2, y = (l.y0 + l.y1) / 2 - 8; ctx.strokeText(t, x, y); ctx.fillText(t, x, y); }
  ctx.restore();
}
// ---------- the defence planner: ditches, wire fence and searchlights, as many as you can pay for ----------
// tap a base and it goes all the way round it, or draw your own line. The battle waits while you plan.
const DIG = {
  ditch: { ic: '⛏', name: 'Ditch', cost: 15, off: 165, txt: 'No soldiers. Zombies slow down climbing through. It never breaks' },
  fence: { ic: '➰', name: 'Wire fence', cost: 15, off: 90, txt: 'Slows and cuts zombies. It wears down, and is put back between waves' },
  light: { ic: '🔦', name: 'Searchlight', cost: 90, off: 75, txt: 'Finds zombies in the dark for every gun around it' },
};
const DIG_LEN = 100;
const digTiles = () => Object.keys(DIG).map((k, i) => { const w = (W - 60 - 16) / 3; return { k, x: 30 + i * (w + 8), y: 200, w, h: 74 }; });
const digMade = k => k === 'light' ? g.structs.filter(s => s.type === 'light' && s.fort).length : (g[k] || []).length;
const digBtns = () => ({ undo: { x: 54, y: H - 56, w: 80, h: 56 }, build: { x: W / 2, y: H - 56, w: 210, h: 56 }, clear: { x: W - 54, y: H - 56, w: 80, h: 56 }, close: { x: W - 40, y: H - 172, w: 52, h: 48 },
  ditch: { x: 38, y: H - 236, w: 56, h: 46 }, fence: { x: 100, y: H - 236, w: 56, h: 46 }, light: { x: 162, y: H - 236, w: 56, h: 46 }, view: { x: 238, y: H - 236, w: 72, h: 46 }, out: { x: W - 88, y: H - 236, w: 48, h: 46 }, in: { x: W - 34, y: H - 236, w: 48, h: 46 } });
function openDig(k) { g.fortMenu = false; g.joy = null; g.dig = { k, items: [], n: 0, z0: ZOOM, view: 'near' }; sfx('pay'); }
function closeDig() { if (g.dig) ZOOM = g.dig.z0; g.dig = null; snapCam(); }
// can a piece lie here? Not inside a base, a corridor, or on top of a tower
function digFree(x, y) {
  if (x < MX0 + 40 || x > MX1 - 40 || y < MY0 + 40 || y > MY1 - 40) return false;
  const inB = b => x > b.x0 - 34 && x < b.x1 + 34 && y > b.y0 - 34 && y < b.y1 + 34; return !inB(baseBox(null)) && !g.obs.some(inB) && !links().some(c => c.link.rects.some(r => x > r.x0 - 22 && x < r.x1 + 22 && y > r.y0 - 22 && y < r.y1 + 22));
}
const digSame = (q, k, x, y, a) => q.k === k && Math.hypot(q.x - x, q.y - y) < 62 && Math.abs(Math.sin(q.a - a)) < 0.6;
function digPiece(k, ax, ay, bx, by, grp) {
  const P = g.dig, x = Math.round((ax + bx) / 2), y = Math.round((ay + by) / 2), a = Math.atan2(by - ay, bx - ax);
  if (!openAt(x, y) || !digFree(x, y) || g.structs.some(s => !s.carried && Math.hypot(s.x - x, s.y - y) < 48) || P.items.some(q => digSame(q, k, x, y, a)) || (g[k] || []).some(q => digSame(Object.assign({ k }, q), k, x, y, a))) return false;
  P.items.push({ k, x, y, a, l: Math.hypot(bx - ax, by - ay) + 8, grp }); return true;
}
function digLine(k, ax, ay, bx, by, grp) { const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / DIG_LEN)); let c = 0; for (let i = 0; i < n; i++) if (digPiece(k, ax + (bx - ax) * i / n, ay + (by - ay) * i / n, ax + (bx - ax) * (i + 1) / n, ay + (by - ay) * (i + 1) / n, grp)) c++; return c; }
function digLight(x, y, grp) { x = Math.round(x); y = Math.round(y); if (!towerSpotOk(x, y) || !digFree(x, y) || g.dig.items.some(q => q.k === 'light' && Math.hypot(q.x - x, q.y - y) < 90)) return false; g.dig.items.push({ k: 'light', x, y, a: 0, grp }); return true; }
// tap a base: all the way round. Tap it again to take that ring off the plan
function digRound(q) {
  const P = g.dig, k = P.k, id = k + (q ? q.id : 'main'), had = P.items.length; P.items = P.items.filter(i => i.grp !== id); if (P.items.length < had) { sfx('pay'); return; }
  const b = baseBox(q), d = DIG[k].off, x0 = b.x0 - d, x1 = b.x1 + d, y0 = b.y0 - d, y1 = b.y1 + d; let n = 0;
  if (k === 'light') { for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) for (const [ox, oy] of [[0, 0], [90, 0], [0, 90], [180, 0], [0, 180], [-60, -60]]) if (digLight(x + ox * sx, y + oy * sy, id)) { n++; break; } }
  else for (const [ax, ay, bx, by] of [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]]) n += digLine(k, ax, ay, bx, by, id);
  if (n) sfx('build'); else { sfx('deny'); P.msg = { t: g.time, s: 'It already has one all the way round' }; }
}
const digCost = () => g.dig.items.reduce((a, q) => a + DIG[q.k].cost, 0);
function digZoom(z, x, y) { const wx = g.cam.x + x / ZOOM, wy = g.cam.y + y / ZOOM; ZOOM = clamp(z, 0.05, 1); g.cam.x = wx - x / ZOOM; g.cam.y = wy - y / ZOOM; g.dig.view = 'free'; }
function digCam(dt) {
  const P = g.dig; if (P.view === 'free') return; let x0, x1, y0, y1;
  if (P.view === 'all') { const B = [baseBox(null), ...g.obs]; x0 = Math.min(...B.map(b => b.x0)) - 240; x1 = Math.max(...B.map(b => b.x1)) + 240; y0 = Math.min(...B.map(b => b.y0)) - 240; y1 = Math.max(...B.map(b => b.y1)) + 240; }
  else { const q = [null, ...g.obs].sort((a, b) => gapTo(baseBox(a), g.hero.x, g.hero.y) - gapTo(baseBox(b), g.hero.x, g.hero.y))[0], b = baseBox(q); x0 = b.x0 - 260; x1 = b.x1 + 260; y0 = b.y0 - 260; y1 = b.y1 + 260; }
  const h = pickBot() - PICK_TOP, k = Math.min(1, dt * 7); ZOOM += (clamp(Math.min(W / (x1 - x0), h / (y1 - y0)), 0.05, 0.8) - ZOOM) * k;
  g.cam.x += ((x0 + x1) / 2 - W / 2 / ZOOM - g.cam.x) * k; g.cam.y += ((y0 + y1) / 2 - (PICK_TOP + h / 2) / ZOOM - g.cam.y) * k;
}
function digDown(p) {
  const P = g.dig, B = digBtns(), hit = Object.keys(B).find(k => inBox(p, B[k])), mid = (PICK_TOP + pickBot()) / 2;
  if (hit === 'close') { closeDig(); sfx('pay'); return; }
  if (DIG[hit]) { P.k = hit; sfx('pay'); return; }
  if (hit === 'view') { P.view = P.view === 'all' ? 'near' : 'all'; sfx('pay'); return; }
  if (hit === 'in' || hit === 'out') { digZoom(hit === 'in' ? ZOOM * 1.35 : ZOOM / 1.35, W / 2, mid); return; }
  if (hit === 'clear') { P.items = []; sfx('pay'); return; }
  if (hit === 'undo') { const l = P.items[P.items.length - 1]; if (l) P.items = P.items.filter(q => q.grp !== l.grp); sfx('pay'); return; }
  if (hit === 'build') { digBuild(); return; }
  if (p.y > pickBot()) return;
  P.down = { x: p.x, y: p.y, moved: false, wx: g.cam.x + p.x / ZOOM, wy: g.cam.y + p.y / ZOOM, grp: 'line' + ++P.n };
}
// drawing: every 100 steps of the finger's path becomes a piece
function digMove(p) {
  const P = g.dig, D = P.down; if (!D || D.stop) return; if (!D.moved && Math.hypot(p.x - D.x, p.y - D.y) < 10) return; D.moved = true; if (P.k === 'light') return;
  const x = g.cam.x + p.x / ZOOM, y = g.cam.y + Math.min(p.y, pickBot()) / ZOOM; for (let i = 0; i < 40; i++) { const d = Math.hypot(x - D.wx, y - D.wy); if (d < DIG_LEN) break; const nx = D.wx + (x - D.wx) / d * DIG_LEN, ny = D.wy + (y - D.wy) / d * DIG_LEN; digPiece(P.k, D.wx, D.wy, nx, ny, D.grp); D.wx = nx; D.wy = ny; }
}
function digUp(p) {
  const P = g.dig, D = P.down; P.down = null; if (!D || D.moved || D.stop) return; const x = g.cam.x + p.x / ZOOM, y = g.cam.y + p.y / ZOOM, m = 24 / ZOOM;
  const q = [null, ...g.obs].find(o => { const b = baseBox(o); return x > b.x0 - Math.min(m, 40) && x < b.x1 + Math.min(m, 40) && y > b.y0 - Math.min(m, 40) && y < b.y1 + Math.min(m, 40); });
  if (q !== undefined) { digRound(q); return; }
  if (P.k === 'light') { const at = P.items.find(i => i.k === 'light' && Math.hypot(i.x - x, i.y - y) < m); if (at) { P.items = P.items.filter(i => i !== at); sfx('pay'); } else if (digLight(x, y, D.grp)) sfx('build'); else { sfx('deny'); P.msg = { t: g.time, s: "A light can't stand there (road or tower in the way)" }; } }
  else P.msg = { t: g.time, s: 'Tap a base, or drag to draw a line' };
}
function digBuild() {
  const P = g.dig, c = digCost(); if (!P.items.length) { P.msg = { t: g.time, s: 'Tap a base or draw a line first' }; sfx('deny'); return; }
  if (g.coins < c) { P.msg = { t: g.time, s: 'You need ● ' + c }; sfx('deny'); return; }
  g.coins -= c; const n = {}, m = 220 + 35 * g.wave;
  for (const q of P.items) {
    n[q.k] = (n[q.k] || 0) + 1; if (g.fx.length < 260) g.fx.push({ k: 'dust', x: q.x, y: q.y, t: 0, life: 0.8 });
    if (q.k === 'light') { const o = obAt(q.x, q.y); addStruct({ kind: 'tower', type: 'light', x: q.x, y: q.y, base: DIG.light.cost, hp: 220, max: 220, fort: true, ob: o ? o.id : null }); }
    else (g[q.k] = g[q.k] || []).push(q.k === 'fence' ? { x: q.x, y: q.y, a: q.a, l: q.l, hp: m, max: m } : { x: q.x, y: q.y, a: q.a, l: q.l });
  }
  closeDig(); g.banner = { text: '🏗 DEFENCES BUILT', t: 0, col: '#7dff6a', sub: Object.keys(n).map(k => n[k] + ' ' + (k === 'light' ? 'SEARCHLIGHT' + (n[k] > 1 ? 'S' : '') : k === 'fence' ? 'FENCE PIECES' : 'DITCH PIECES')).join(' · ') }; sfx('build'); buzz(40);
}
let digTick = 0;
function updateDigs(dt) {
  const D = g.ditch || [], F = g.fence || []; if (!D.length && !F.length) return; digTick = (digTick + 1) % 3;
  for (let i = digTick; i < g.zombies.length; i += 3) {   // a third of the horde each frame
    const z = g.zombies[i]; if (z.hp <= 0 || z.type === 'nest') continue;
    const on = q => { const dx = z.x - q.x, dy = z.y - q.y; if (dx > 75 || dx < -75 || dy > 75 || dy < -75) return false; const c = Math.cos(q.a), n = Math.sin(q.a); return Math.abs(dx * c + dy * n) < q.l / 2 + 6 && Math.abs(-dx * n + dy * c) < 26; };
    for (const q of D) if (on(q)) { z.slow = Math.max(z.slow || 0, 0.35); break; }
    for (const q of F) if (q.hp > 0 && on(q)) { z.slow = Math.max(z.slow || 0, 0.35); hurtZombie(z, (2 + g.wave * 0.4) * dt * 3); q.hp -= (z.dmg || 8) * (z.type === 'brute' || z.giant ? 1.2 : 0.25) * dt * 3; break; }
  }
  // torn pieces lie flat and are put back between waves, free
  if (g.toSpawn === 0 && !g.zombies.some(z => z.type !== 'nest' && !z.fromNest && z.hp > 0)) for (const q of F) if (q.hp < q.max) q.hp = Math.min(q.max, Math.max(1, q.hp) + q.max * 0.12 * dt);
}
// a new base or corridor clears the pieces it stands on
function digClean() { for (const k of ['ditch', 'fence']) if (g[k] && g[k].length) g[k] = g[k].filter(q => digFree(q.x, q.y)); }
function drawDigPiece(k, q, plan) {
  if (q.x < g.cam.x - 90 || q.x > g.cam.x + viewW() + 90 || q.y < g.cam.y - 90 || q.y > g.cam.y + viewHh() + 90) return;
  const h = (q.l || 108) / 2; ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.a); if (plan) ctx.globalAlpha = 0.6 + 0.25 * Math.sin(g.time * 5);
  if (k === 'ditch') { ctx.fillStyle = '#8a6a42'; rr(ctx, -h - 3, -21, 2 * h + 6, 42, 14); ctx.fill(); ctx.fillStyle = '#4a3420'; rr(ctx, -h, -14, 2 * h, 28, 10); ctx.fill(); ctx.fillStyle = '#2e2013'; rr(ctx, -h + 2, -13, 2 * h - 4, 14, 7); ctx.fill(); ctx.fillStyle = '#a5834f'; for (let i = -h + 8; i < h; i += 27) { ctx.beginPath(); ctx.ellipse(i, i % 2 ? 19 : -19, 8, 4, 0, 0, 6.283); ctx.fill(); } }
  else {
    const dead = !plan && q.hp <= 0; if (dead) ctx.globalAlpha = 0.4; else if (!plan) ctx.globalAlpha = 0.6 + 0.4 * q.hp / q.max;
    ctx.fillStyle = '#4e4032'; for (const i of [-h + 5, 0, h - 5]) ctx.fillRect(i - 3, dead ? -4 : -15, 6, dead ? 8 : 30);
    ctx.strokeStyle = plan ? '#e9f2ff' : '#a9b0b8'; ctx.lineWidth = 2; for (const o of dead ? [0] : [-8, 0, 8]) { ctx.beginPath(); for (let i = -h; i <= h; i += 5) { const y = o + Math.sin(i * 0.36) * 6; i === -h ? ctx.moveTo(i, y) : ctx.lineTo(i, y); } ctx.stroke(); }
  }
  if (plan) { ctx.globalAlpha = 0.9; ctx.strokeStyle = '#7dff6a'; ctx.lineWidth = Math.max(3, 2.2 / ZOOM); ctx.beginPath(); ctx.moveTo(-h, 0); ctx.lineTo(h, 0); ctx.stroke(); }
  ctx.restore();
}
function drawDigs() { for (const q of g.ditch || []) drawDigPiece('ditch', q); for (const q of g.fence || []) drawDigPiece('fence', q); }
function drawDigPlan() {
  const P = g.dig; if (!P) return; ctx.save(); const u = 0.8 / ZOOM;
  for (const q of [null, ...g.obs]) { const b = baseBox(q), [x] = baseMid(q), has = P.items.some(i => i.grp === P.k + (q ? q.id : 'main')); ctx.strokeStyle = has ? '#7dff6a' : 'rgba(255,210,74,0.9)'; ctx.lineWidth = 4 * u; ctx.setLineDash([14 * u, 8 * u]); ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); ctx.setLineDash([]);
    ctx.font = '900 ' + Math.round(15 * u) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 5 * u; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; const y = (b.y0 + b.y1) / 2, t = (has ? '✓ ' : '') + baseTag(q); ctx.strokeText(t, x, y); ctx.fillStyle = has ? '#7dff6a' : '#ffd24a'; ctx.fillText(t, x, y); }
  for (const q of P.items) if (q.k !== 'light') drawDigPiece(q.k, q, true); else { ctx.fillStyle = 'rgba(255,240,170,0.25)'; ctx.beginPath(); ctx.arc(q.x, q.y, 230, 0, 6.283); ctx.fill(); ctx.fillStyle = '#20262e'; ctx.strokeStyle = '#7dff6a'; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(q.x, q.y, 14 * u, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.font = Math.round(16 * u) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🔦', q.x, q.y + u); }
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function drawDigHUD() {
  const P = g.dig, B = digBtns(), D = DIG[P.k], c = digCost(), n = P.items.length, ok = n && g.coins >= c;
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(10,14,20,0.9)'; rr(ctx, 8, H - 206, W - 16, 196, 20); ctx.fill();
  const line = (t, y, f, col, sz) => { ctx.font = f + ' ' + sz + 'px system-ui'; const k = Math.min(1, (W - 40) / ctx.measureText(t).width); ctx.font = f + ' ' + sz * k + 'px system-ui'; ctx.fillStyle = col; ctx.fillText(t, W / 2, y); };
  ctx.fillStyle = '#ffd24a'; ctx.font = '900 21px system-ui'; ctx.fillText(D.ic + ' ' + D.name.toUpperCase() + ' · no limit', W / 2 - 22, H - 184);
  ctx.fillStyle = '#fff'; ctx.font = '800 15px system-ui'; ctx.fillText(P.k === 'light' ? 'Tap a base, or tap any spot' : 'Tap a base: all the way round it', W / 2 - 22, H - 158);
  if (P.msg && g.time - P.msg.t < 2.5) line(P.msg.s, H - 132, '800', '#ff9a7a', 15); else line(P.k === 'light' ? 'Tap a planned light to remove it' : 'Or drag to draw your own line · two fingers move the map', H - 132, '700', '#9fe8a0', 14);
  line(D.txt, H - 107, '600', '#bbb', 13);
  const btn = (r, col, t, f) => { ctx.fillStyle = col; rr(ctx, r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, 14); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = f; ctx.fillText(t, r.x, r.y + 1); }, bl = 'rgba(30,60,110,0.95)';
  btn(B.undo, 'rgba(60,70,90,0.95)', '↶ Undo', '900 16px system-ui'); btn(B.clear, 'rgba(60,70,90,0.95)', 'Clear', '900 16px system-ui'); btn(B.close, 'rgba(160,50,50,0.95)', '✕', '900 24px system-ui');
  btn(B.build, ok ? 'rgba(40,150,60,0.96)' : 'rgba(90,90,90,0.9)', 'BUILD  ● ' + c, '900 21px system-ui');
  for (const k in DIG) { btn(B[k], k === P.k ? '#b8860b' : bl, DIG[k].ic, '25px system-ui'); if (k === P.k) { ctx.strokeStyle = '#ffe680'; ctx.lineWidth = 3; ctx.stroke(); } }
  btn(B.view, bl, P.view === 'all' ? '🎯 Here' : '🗺 All', '900 15px system-ui'); btn(B.out, bl, '−', '900 28px system-ui'); btn(B.in, bl, '+', '900 28px system-ui');
  const t = String(Math.round(g.coins)); ctx.font = '900 24px system-ui'; const tw = ctx.measureText(t).width; ctx.fillStyle = 'rgba(10,14,20,0.8)'; rr(ctx, W - tw - 62, 16, tw + 50, 38, 19); ctx.fill(); coinIcon(W - tw - 40, 35, 12); ctx.fillStyle = '#ffe680'; ctx.textAlign = 'right'; ctx.fillText(t, W - 22, 36);
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
// ---------- fortifications: a build menu for the defence line outside the walls ----------
const FORTS = {
  trench: { ic: '⛏', name: 'Trench', txt: '3 riflemen in cover across a road; zombies slow crossing', base: 80, step: 40, max: 4, n: () => (g.trenches || []).length },
  wire:   { ic: '➰', name: 'Barbed Wire', txt: 'Across a road: zombies get caught, slowed and cut up', base: 40, step: 15, max: 8, n: () => (g.wires || []).length },
  pill:   { ic: '🛡', name: 'Pillbox', txt: 'Concrete machine gun nest: 4× tower armour', base: 180, step: 60, max: 3, n: () => g.structs.filter(s => s.type === 'pill').length },
  watch:  { ic: '🗼', name: 'Watchtower', txt: 'Towers & trenches nearby shoot 20% further; big light at night', base: 120, step: 40, max: 3, n: () => g.structs.filter(s => s.type === 'watch').length },
  sniper: { ic: '🎯', name: 'Sniper Nest', txt: 'Raised nest: a marksman picks off tough zombies far out', base: 150, step: 50, max: 4, n: () => g.structs.filter(s => s.type === 'sniper' && s.fort).length },
};
const TWR = k => k === 'pill' || k === 'watch' || k === 'sniper';
const fortMax = k => FORTS[k].max + Math.min(6, g.obs.length);   // every extra base lets you build one more of each
const fortCost = k => FORTS[k].base + FORTS[k].step * FORTS[k].n();
const fortBtn = () => ({ x: W - 44, y: H - 398, r: 27 });
const fortOpen = () => g.done.has('squad');
const FY = 286, FR = () => clamp(Math.floor((H - FY - 170) / 5), 74, 102), NF = () => Object.keys(FORTS).length;
const fortRows = () => Object.keys(FORTS).map((k, i) => ({ k, x: 30, y: FY + i * FR(), w: W - 60, h: FR() - 9 }));
const ordBtnOf = r => ({ x: r.x + r.w - 76, y: r.y + r.h - 30, w: 130, h: 40 });
const areaRow = () => ({ x: 30, y: FY + NF() * FR(), w: 232, h: 60 });
const autoRow = () => ({ x: 272, y: FY + NF() * FR(), w: W - 302, h: 60 });
function drawFortBtn() {
  if (!fortOpen() || g.carry || g.ordAim) return; const b = fortBtn();
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 3, 0, 6.283); ctx.fill();
  ctx.fillStyle = g.fortMenu ? '#ffb02e' : '#6a5a3a'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
  ctx.font = '26px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText('🏗', b.x, b.y);
  ctx.font = '900 13px system-ui'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText('FORTIFY', b.x - b.r - 32, b.y); ctx.fillStyle = '#ffe680'; ctx.fillText('FORTIFY', b.x - b.r - 32, b.y);
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function drawFortMenu() {
  if (!g.fortMenu) return;
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, 0, W, H); ctx.textBaseline = 'middle';
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 28px system-ui'; ctx.fillText('🏗 FORTIFY', W / 2 + 62, 150); ctx.fillStyle = '#ddd'; ctx.font = '700 15px system-ui'; const lp = Math.round((FN.base.main || 0) * 100); if (lp) ctx.fillStyle = '#ffd24a'; ctx.fillText(lp ? '🔗 Linked defences: +' + lp + '% strength' : '🔗 Forts close together get stronger', W / 2 + 62, 182);
  for (const r of digTiles()) { const D = DIG[r.k], n = digMade(r.k); ctx.fillStyle = '#1f3a2a'; rr(ctx, r.x, r.y, r.w, r.h, 14); ctx.fill(); ctx.strokeStyle = '#7dff6a'; ctx.lineWidth = 3; ctx.stroke(); ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '26px system-ui'; ctx.fillText(D.ic, r.x + r.w / 2, r.y + 20); ctx.font = '900 15px system-ui'; ctx.fillText(D.name, r.x + r.w / 2, r.y + 43); ctx.fillStyle = '#9fe8a0'; ctx.font = '700 12px system-ui'; ctx.fillText(n ? n + ' built · no limit' : 'no limit', r.x + r.w / 2, r.y + 61); }
  for (const r of fortRows()) {
    const F = FORTS[r.k], n = F.n(), full = n >= fortMax(r.k), c = fortCost(r.k), can = !full && g.coins >= c;
    ctx.fillStyle = can ? '#2a2f38' : 'rgba(42,47,56,0.6)'; rr(ctx, r.x, r.y, r.w, r.h, 16); ctx.fill(); ctx.strokeStyle = can ? '#ffd24a' : '#555'; ctx.lineWidth = 3; ctx.stroke();
    ctx.textAlign = 'center'; ctx.font = '44px system-ui'; ctx.fillStyle = '#ffd24a'; ctx.fillText(F.ic, r.x + 46, r.y + r.h / 2);
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 21px system-ui'; ctx.fillText(F.name + '  ' + n + '/' + fortMax(r.k), r.x + 90, r.y + 30);
    ctx.fillStyle = '#ddd'; ctx.font = '700 13px system-ui'; wrapText(F.txt, r.x + 90, r.y + 56, r.w - (ltOn() ? 250 : 110), 17);
    ctx.textAlign = 'right'; ctx.fillStyle = full ? '#7dff6a' : can ? '#ffe680' : '#ff7a6a'; ctx.font = '900 18px system-ui'; ctx.fillText(full ? 'MAX' : '● ' + c, r.x + r.w - 16, r.y + 30);
    if (ltOn() && !fortFull(r.k)) { const b = ordBtnOf(r); ctx.fillStyle = '#2a6ab0'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 10); ctx.fill(); ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '900 15px system-ui'; ctx.fillText('🎖 ORDER', b.x, b.y + 1); }
    if (pending(r.k)) { ctx.textAlign = 'left'; ctx.fillStyle = '#7fe8ff'; ctx.font = '800 13px system-ui'; ctx.fillText(pending(r.k) + ' ordered', r.x + 90, r.y + r.h - 12); }
  }
  if (ltOn()) { const a = areaRow(); ctx.fillStyle = '#1f4a7a'; rr(ctx, a.x, a.y, a.w, a.h, 14); ctx.fill(); ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui'; ctx.fillText('🎖 FORTIFY AN AREA', a.x + a.w / 2, a.y + a.h / 2 - 10); ctx.font = '600 13px system-ui'; ctx.fillText('Tap a place, he plans it', a.x + a.w / 2, a.y + a.h / 2 + 13);
    const u = autoRow(); ctx.fillStyle = g.fortOwn ? '#3a4048' : '#1f5a34'; rr(ctx, u.x, u.y, u.w, u.h, 14); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui'; ctx.fillText(g.fortOwn ? '✋ You plan the forts' : '🎖 LT builds by himself', u.x + u.w / 2, u.y + u.h / 2 - 10); ctx.font = '600 13px system-ui'; ctx.fillText(g.fortOwn ? 'Tap to let the LT do it' : 'War chest: ● ' + Math.floor(g.lt.chest || 0), u.x + u.w / 2, u.y + u.h / 2 + 13);
    if ((g.orders || []).length) { ctx.fillStyle = '#ff9a7a'; ctx.font = '800 14px system-ui'; ctx.textAlign = 'center'; ctx.fillText(g.orders.length + ' jobs waiting · tap here to cancel them all (coins back)', W / 2, a.y + a.h + 22); } }
  if (!ltOn()) { ctx.textAlign = 'center'; ctx.fillStyle = '#ffd24a'; ctx.font = '800 15px system-ui'; ctx.fillText('🎖 Finish your first base and the LT takes building orders (' + basicsLeft() + ' to go)', W / 2, FY + NF() * FR() + 6); }
  const cl = { x: W / 2, y: FY + NF() * FR() + (ltOn() ? 132 : 40) }; ctx.textAlign = 'center'; ctx.fillStyle = '#6a6f78'; rr(ctx, cl.x - 90, cl.y - 26, 180, 52, 14); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 20px system-ui'; ctx.fillText('CLOSE', cl.x, cl.y + 1);
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function fortTap(p) {
  const b = fortBtn();
  if (fortOpen() && !g.carry && Math.hypot(p.x - b.x, p.y - b.y) < b.r + 8) { g.fortMenu = !g.fortMenu; g.carAim = g.heliAim = false; sfx('pay'); return true; }
  if (!g.fortMenu) return false;
  const dt_ = digTiles().find(q => p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h); if (dt_) { openDig(dt_.k); return true; }
  const r = fortRows().find(q => p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h);
  if (r && ltOn() && !fortFull(r.k)) { const b = ordBtnOf(r); if (Math.abs(p.x - b.x) < b.w / 2 + 6 && Math.abs(p.y - b.y) < b.h / 2 + 6) { g.ordAim = r.k; g.fortMenu = false; sfx('pay'); return true; } }
  if (ltOn()) { const a = areaRow(), u = autoRow(); if (p.x > u.x && p.x < u.x + u.w && p.y > u.y && p.y < u.y + u.h) { g.fortOwn = !g.fortOwn; sfx('pay'); return true; }
    if (p.x > a.x && p.x < a.x + a.w && p.y > a.y && p.y < a.y + a.h) { g.ordAim = 'area'; g.fortMenu = false; sfx('pay'); return true; }
    if ((g.orders || []).length && p.y > a.y + a.h && p.y < a.y + a.h + 40) { cancelOrders(); return true; } }
  if (r) { const F = FORTS[r.k], c = fortCost(r.k); if (F.n() >= fortMax(r.k) || g.coins < c) { sfx('deny'); return true; }
    g.coins -= c; g.carry = { kind: r.k, cost: c }; g.fortMenu = false; sfx('pay');
    g.banner = { text: F.ic + ' PLACE THE ' + F.name.toUpperCase(), t: 0, col: '#7dff6a', sub: r.k === 'trench' || r.k === 'wire' ? 'WALK OUT TO A ROAD, THEN TAP PLACE HERE' : 'WALK TO THE SPOT, THEN TAP PLACE HERE' }; return true; }
  g.fortMenu = false; return true;
}
function placeFort(k, x, y, cost) {
  if (k === 'trench') return digTrench(x, y);
  if (k === 'wire') return layWire(x, y);
  const o = obAt(x, y), hp = k === 'pill' ? 700 : k === 'sniper' ? 320 : 260; addStruct({ kind: 'tower', type: k, x, y, base: cost, hp, max: hp, fort: true, ob: o ? o.id : null });
  g.fx.push({ k: 'pillar', x, y, t: 0, life: 1.1 }); sfx('build'); buzz(25);
}
const fortSpotOk = (k, x, y) => k === 'trench' ? trenchOk(x, y) : k === 'wire' ? wireOk(x, y) : towerSpotOk(x, y);
// ---------- second in command: give him spots or a whole area; he walks out, builds, and keeps the line repaired ----------
const pending = k => (g.orders || []).filter(o => o.k === k).length;
const fortFull = k => FORTS[k].n() + pending(k) >= fortMax(k);
const ltOn = () => !!g.lt && !!g.ltCmd;   // takes orders, keeps a war chest and calls support
const ltMax = () => 120 + 15 * g.wave;
function ltArrive() { const h = HQ; g.lt = { chest: 0, x: h.x, y: h.y + 20, hp: ltMax(), st: 'idle', cd: 0, walk: 0, ang: 1.57, rt: 0, bt: 0, noLight: false }; g.orders = g.orders || []; g.wireSpots = g.wireSpots || [];
  g.texts.push({ x: h.x, y: h.y - 60, text: '🎖 The LT reports in', t: 0 });
  g.banner = { text: '🎖 THE LT JOINS YOU', t: 0, col: '#ffd24a', sub: 'HE FIGHTS BESIDE YOU AND FIXES WHAT BREAKS' }; }
// who turns up when. One arrival at a time, each with its own short scene. g.beats remembers who has come in this run.
const STONE_ID = 99;
const stoneOf = () => g.soldiers.find(s => s.i === STONE_ID);
function updateArrivals() {
  if (tale) return;   // one scene at a time
  const B = g.beats || (g.beats = {});
  if (!B.lt && (g.done.has('gateN') || g.region > 1)) { B.lt = 1; if (!g.lt) { ltArrive(); if (g.region === 1) tellStory('lt'); } return; }
  if (!B.squad && g.squadLvl) { B.squad = 1; if (g.sup == null) { g.sup = 30; addRuins(AREAS[0], 1); } if (g.region === 1) tellStory('squad'); return; }
  if (B.drop === 1) { B.drop = 2; if (g.region === 1) tellStory('drop'); return; }
  if (!B.stone && basicsDone()) {
    B.stone = 1; const m = soldierMax() * 6;
    g.soldiers.push({ i: STONE_ID, chief: true, name: 'SGT STONE', home: { x: HQ.x + 80, y: HQ.y + 60 }, x: GATES.N.pad[0], y: C.y0 + 90, hp: m, max: m, cd: 0, ang: 1.57, walk: 0, respawnT: 0, skin: 'hero' });
    g.fx.push({ k: 'pillar', x: GATES.N.pad[0], y: C.y0 + 90, t: 0, life: 1.1 });
    g.banner = { text: '⭐ SERGEANT STONE JOINS ⭐', t: 0, col: '#ffd24a', sub: 'THIRD IN COMMAND: GUARDS, BUILDS AND REPAIRS' }; sfx('build');
    if (g.region === 1) tellStory('stone'); return;
  }
  if (!g.ltCmd && g.lt && basicsDone()) { g.ltCmd = true; g.lt.chest = Math.max(g.lt.chest || 0, 150); g.texts.push({ x: g.lt.x, y: g.lt.y - 90, text: '🎖 Ready for orders: tap 🏗', t: 0 }); }
}
// pay: { keep } = the war chest pays first, then your coins, leaving you at least `keep`
function refundOrder(o) { const ch = o.ch || 0; if (ch && g.lt) g.lt.chest = (g.lt.chest || 0) + ch; g.coins += o.cost - (g.lt ? ch : 0); }
function addOrder(k, x, y, silent, pay) {
  const F = FORTS[k], c = fortCost(k) + F.step * pending(k);
  if (fortFull(k)) { if (!silent) { sfx('deny'); g.texts.push({ x, y: y - 50, text: F.name + ': max reached', t: 0 }); } return false; }
  if (!fortSpotOk(k, x, y) || (g.orders || []).some(o => Math.hypot(o.x - x, o.y - y) < (TWR(o.k) || TWR(k) ? 100 : 150))) { if (!silent) { sfx('deny'); g.texts.push({ x, y: y - 50, text: "Can't build there", t: 0 }); } return false; }
  const ch = pay && g.lt ? Math.min(c, Math.floor(g.lt.chest || 0)) : 0;
  if (g.coins < c - ch + (pay && c > ch ? pay.keep : 0)) { if (pay) pay.poor = true; if (!silent) { sfx('deny'); g.texts.push({ x, y: y - 50, text: 'Not enough coins', t: 0 }); } return false; }
  if (ch) g.lt.chest -= ch; g.coins -= c - ch; g.orders.push({ k, x: Math.round(x), y: Math.round(y), cost: c, ch }); if (!silent) { sfx('pay'); g.fx.push({ k: 'pillar', x, y, t: 0, life: 0.5 }); } return true;
}
// "fortify this area": wire further out on each road, a trench behind it, a watchtower and a pillbox beside the road
function planArea(cx, cy) {
  const R = 460, picks = [], pay = { keep: 0 };
  for (let r = 0; r < chevrons.length; r++) { if (!edgeOn(EDGES[r])) continue; for (const c of chevrons[r]) { if (Math.hypot(c.x - cx, c.y - cy) > R || safeAt(c.x, c.y, 140)) continue; if (picks.every(p => Math.hypot(p.x - c.x, p.y - c.y) > 300)) picks.push(c); } }
  picks.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  let n = 0;
  for (const c of picks.slice(0, 3)) {
    const out = Math.hypot(c.x + Math.cos(c.a) * 10 - HQ.x, c.y + Math.sin(c.a) * 10 - HQ.y) > Math.hypot(c.x - HQ.x, c.y - HQ.y) ? 1 : -1;   // which way leads away from home
    if (addOrder('wire', c.x + Math.cos(c.a) * 160 * out, c.y + Math.sin(c.a) * 160 * out, true, pay)) n++;
    if (addOrder('trench', c.x, c.y, true, pay)) n++;
  }
  const c0 = picks[0] || { x: cx, y: cy, a: 0 };
  for (const [k, side] of [['watch', 1], ['pill', -1], ['sniper', 1]]) for (const d of k === 'sniper' ? [300, 360, 240] : [150, 200, 250, 110]) { const px = c0.x - Math.sin(c0.a) * d * side, py = c0.y + Math.cos(c0.a) * d * side; if (addOrder(k, px, py, true, pay)) { n++; break; } }
  g.texts.push({ x: cx, y: cy - 60, text: n ? '🎖 ' + n + ' jobs planned' + (pay.poor ? ', the rest needs more coins' : '') : pay.poor ? '🎖 Not enough coins' : '🎖 Nothing to build here', t: 0 }); sfx(n ? 'build' : 'deny');
  g.fx.push({ k: 'pillar', x: cx, y: cy, t: 0, life: 0.8 });
}
function cancelOrders() { for (const o of g.orders || []) refundOrder(o); g.orders = []; if (g.lt && g.lt.job && g.lt.job.o) g.lt.job = null; g.fortT = 20; sfx('pay'); }
// left to himself the LT plans the defence line: every road the horde uses gets wire and a trench first, then a watchtower
// and a pillbox, then a sniper nest. He builds close to the bases so it all links up. The war chest pays; he only uses your coins above 300.
const FORT_PLAN = [['trench', 'wire'], ['pill', 'watch'], ['sniper']];
const helperUp = () => { const s = stoneOf(); return s && s.hp > 0 && !g.stoneGo ? s : null; };
const ltAway = () => !g.lt || g.lt.hp <= 0 || g.lt.st === 'heal' || !!(g.op && g.op.lead === 'lt');
function updateForts(dt) {
  if (g.fortOwn || !ltOn() || !fortOpen() || (g.fortT = (g.fortT || 0) - dt) > 0) return; g.fortT = 3;
  if (g.orders.length >= 2 || (ltAway() && !helperUp()) || g.hq.hp < g.hq.max * 0.5) return;
  const B = baseBoxes(), F = [...fortNodes(), ...g.orders], c = [], bad = g.badSpots || [];
  for (let r = 0; r < chevrons.length; r++) { if (!edgeOn(EDGES[r])) continue;
    for (const p of chevrons[r]) { const d = Math.min(...B.map(b => gapTo(b, p.x, p.y))), used = g.openEdges.has(r); if (d < 170 || d > 330 || !openAt(p.x, p.y) || safeAt(p.x, p.y, 140) || (!used && gapTo(B[0], p.x, p.y) === d)) continue; c.push({ x: p.x, y: p.y, a: p.a, v: d - (g.hotEdges.has(r) ? 400 : used ? 200 : 0) + 0.2 * Math.hypot(p.x - HQ.x, p.y - HQ.y) }); } }
  const spots = []; for (const p of c.sort((a, b) => a.v - b.v)) if (spots.length < 8 && spots.every(q => Math.hypot(p.x - q.x, p.y - q.y) > 380)) spots.push(p);
  for (const kinds of FORT_PLAN) for (const p of spots) for (const k of kinds) {
    if (fortFull(k) || F.some(q => q.k === k && Math.hypot(q.x - p.x, q.y - p.y) < 300)) continue;
    const out = Math.hypot(p.x + Math.cos(p.a) * 10 - HQ.x, p.y + Math.sin(p.a) * 10 - HQ.y) > Math.hypot(p.x - HQ.x, p.y - HQ.y) ? 1 : -1, at = [];
    if (k === 'trench') at.push([p.x, p.y]); else if (k === 'wire') for (const d of [160, 200, 150]) at.push([p.x + Math.cos(p.a) * d * out, p.y + Math.sin(p.a) * d * out]);
    else for (const d of k === 'sniper' ? [230, 270, 310] : [150, 190, 230, 120]) for (const sd of k === 'pill' ? [-1, 1] : [1, -1]) at.push([p.x - Math.sin(p.a) * d * sd, p.y + Math.cos(p.a) * d * sd]);
    for (const [x, y] of at) { if (bad.some(q => Math.hypot(q.x - x, q.y - y) < 60)) continue; const pay = { keep: 300 };
      if (addOrder(k, x, y, true, pay)) { const who = ltAway() ? helperUp() : g.lt; if (!g.fortSaid) { g.fortSaid = true; g.banner = { text: '🎖 THE LT IS FORTIFYING', t: 0, col: '#ffd24a', sub: 'HIS WAR CHEST PAYS · TURN IT OFF IN 🏗' }; } g.texts.push({ x: who.x, y: who.y - 95, text: '🎖 ' + FORTS[k].ic + ' ' + FORTS[k].name + ' next', t: 0 }); return; }
      if (pay.poor) return; }   // save up for it
  }
}
// ---------- third in command: Sergeant Stone builds and repairs near the main base, and runs things when the LT is down or away ----------
function stoneWork(s) {
  const L = g.lt;
  if (!ltOn() || g.stoneGo || s.rest || squadOrd() !== 'auto' || !g.calm) return s.work = null;
  const w = s.work, box = baseBoxes()[0], R = ltAway() ? 1500 : 700, mine = (x, y) => gapTo(box, x, y) < R, his = L && L.job;
  if (w && (w.o ? g.orders.includes(w.o) && !(his && his.o === w.o) : w.fix ? w.fix.hp > 0 && w.fix.hp < w.fix.max * 0.95 : w.brace ? g.walls.has(w.brace) && !g.orders.length : w.coin ? (w.age = (w.age || 0) + 1) < 400 && g.coins_.some(c => !c.fly && Math.abs(c.x - w.x) < 90 && Math.abs(c.y - w.y) < 90) : w.tower.broken || w.tower.hp < w.tower.max * 0.95)) return w;
  s.work = null; s.bt = 0; let b = null, bd = 1e9;
  for (const o of g.orders) { if ((his && his.o === o) || !mine(o.x, o.y)) continue; const d = dist(s, o); if (d < bd) { bd = d; b = { o, x: o.x, y: o.y, t: 3 }; } }
  if (!b) for (const q of g.wires || []) if (q.hp < q.max * 0.6 && mine(q.x, q.y) && !(his && his.fix === q)) { b = { fix: q, x: q.x, y: q.y + 30, t: 2 }; break; }
  if (!b) for (const q of g.structs) if (q.kind === 'tower' && q.fort && !q.carried && (q.broken || q.hp < q.max * 0.6) && mine(q.x, q.y) && !(his && his.tower === q)) { b = { tower: q, x: q.x, y: q.y + 50, t: q.broken ? 5 : 2 }; break; }
  if (!b) { const c = coinPile(s, 800, box, 2); if (c) b = { coin: 1, x: c.x, y: c.y, t: 0.01 }; }
  if (!b) b = braceJob(s, true, his && his.brace);
  if (b && b.o) g.texts.push({ x: s.x, y: s.y - 105, text: '★ I\'ll build the ' + FORTS[b.o.k].name.toLowerCase(), t: 0 });
  return s.work = b;
}
// a finished building or repair job, whoever did it
function drawBrace(q, n) {
  if (q.x > g.cam.x + viewW() + 60 || q.x + q.w < g.cam.x - 60 || q.y > g.cam.y + viewHh() + 60 || q.y + q.h < g.cam.y - 60) return;
  const hz = q.w >= q.h, L = hz ? q.w : q.h, k = Math.max(2, Math.round(L / 60));
  ctx.save(); ctx.strokeStyle = '#4a3a20'; ctx.lineWidth = 1.5;
  for (let i = 0; i < k; i++) { const p = (i + 0.5) / k * L; for (let r = 0; r < n; r++) { const x = hz ? q.x + p + (r % 2) * 6 : q.x + q.w + 6, y = hz ? q.y + q.h + 6 - r * 7 : q.y + p + 8 - r * 7; ctx.fillStyle = r % 2 ? '#d2b77e' : '#bfa269'; ctx.beginPath(); ctx.ellipse(x, y, 13, 6, 0, 0, 6.283); ctx.fill(); ctx.stroke(); } }
  ctx.restore();
}
// paid from the LT's chest, never your coins. With an empty chest they do it by hand: free, but slower
const canPay = c => ((g.lt && g.lt.chest) || 0) >= c;
function payJob(c) { if (canPay(c)) g.lt.chest -= c; }
// the next wall to reinforce. Stone keeps to the main base, the LT starts with the corridors, then the other bases, then helps Stone
function braceJob(u, main, other) {
  if (g.fortOwn) return null; let best = null, bv = 1e9; const br = g.brace || {};
  for (const id of g.walls) {
    const q = SEC[id], w = g.wallHp[id], n = br[id] || 0; if (!q || !secLive(q) || !w || w.hp <= 0 || n >= BRACE_MAX || id === other || (main && q.fwd)) continue;
    const o = q.ob && obOf(q.ob), x = q.x + q.w / 2, y = q.y + q.h / 2; let B = o ? [(o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2] : [HQ.x, HQ.y]; const lc = q.link && links().find(c => c.id === q.ob); if (lc) B = linkPoint(lc, linkParam(lc, x, y)[0]);
    if (g.zombies.some(z => z.hp > 0 && z.type !== 'nest' && Math.abs(z.x - x) < 160 && Math.abs(z.y - y) < 160)) continue;
    const d = Math.hypot(B[0] - x, B[1] - y) || 1, v = n * 1500 + Math.hypot(u.x - x, u.y - y) - (main ? 0 : q.link ? 900 : q.fwd ? 500 : 0);
    if (v < bv) { bv = v; best = { brace: id, x: x + (B[0] - x) / d * 46, y: y + (B[1] - y) / d * 46, t: canPay(braceCost(id)) ? 3 : 8 }; }
  }
  return best;
}
// where the LT stands when there is nothing left to do: he walks a round of the corridors and bases
function ltPost() {
  const P = []; for (const c of links()) { const p = linkPoint(c, c.link.len / 2); P.push([p[0], p[1]]); } for (const o of g.obs) { P.push([(o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2 + 60]); } P.push([HQ.x - 60, HQ.y + 60]);
  return P[Math.floor(g.time / 25) % P.length];
}
function finishJob(j, ic) {
  if (j.coin) return;
  if (j.brace) { const w = g.wallHp[j.brace], q = SEC[j.brace]; if (!w || !q) return; payJob(braceCost(j.brace)); g.brace = g.brace || {}; g.brace[j.brace] = (g.brace[j.brace] || 0) + 1; const f = w.hp / w.max; w.max = wallMax(j.brace); w.hp = w.max * Math.min(1, f + 0.2); g.texts.push({ x: q.x + q.w / 2, y: q.y - 55, text: ic + ' ' + (q.cp ? 'Checkpoint' : q.link ? 'Connection' : 'Wall') + ' reinforced +' + g.brace[j.brace] * 20 + '%', t: 0 }); sfx('build'); return; }
  if (j.o) { g.orders = g.orders.filter(o => o !== j.o); if (fortSpotOk(j.o.k, j.o.x, j.o.y)) { placeFort(j.o.k, j.o.x, j.o.y, j.o.cost); g.texts.push({ x: j.o.x, y: j.o.y - 70, text: ic + ' ' + FORTS[j.o.k].name + ' done', t: 0 }); FN.t = 0; } else { refundOrder(j.o); (g.badSpots = g.badSpots || []).push({ x: j.o.x, y: j.o.y }); g.texts.push({ x: j.o.x, y: j.o.y - 70, text: 'Spot blocked: coins back', t: 0 }); } }
  else if (j.fix) { j.fix.hp = j.fix.max; g.texts.push({ x: j.fix.x, y: j.fix.y - 50, text: '🔧 Wire fixed', t: 0 }); }
  else if (j.tower) { Object.assign(j.tower, { broken: false, hp: j.tower.max, pop: j.tower.broken ? 0 : j.tower.pop }); g.texts.push({ x: j.tower.x, y: j.tower.y - 140, text: '🔧 Repaired', t: 0 }); }
  else if (j.hq || j.gate || j.wall) { const o = j.hq ? g.hq : j.gate || j.wall; o.hp = o.max; g.texts.push({ x: j.x, y: j.y - 80, text: '🔧 ' + (j.hq ? 'HQ' : j.gate ? 'Gate' : 'Wall') + ' repaired', t: 0 }); }
  sfx('build');
}
// the zombie threatening something of yours that is closest to him, within R
function ltThreat(L, R = 2200) {
  const boxes = [{ x0: C.x0, y0: C.y0, x1: C.x1, y1: C.y1 }, ...g.obs.map(o => ({ x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1 }))];
  for (const s of g.structs) if (!s.broken && (s.kind === 'tower' || s.kind === 'bhq')) { const b = boxes.find(b => s.x > b.x0 && s.x < b.x1 && s.y > b.y0 && s.y < b.y1); if (!b) boxes.push({ x0: s.x - 1, y0: s.y - 1, x1: s.x + 1, y1: s.y + 1 }); }
  for (const t of g.trenches || []) boxes.push({ x0: t.x - 100, y0: t.y - 30, x1: t.x + 100, y1: t.y + 30 });
  for (const w of g.wires || []) boxes.push({ x0: w.x - 90, y0: w.y - 30, x1: w.x + 90, y1: w.y + 30 });
  let best = null, bd = R;
  for (const z of g.zombies) {
    if (z.hp <= 0 || z.type === 'nest') continue;
    if (!boxes.some(b => Math.hypot(Math.max(0, b.x0 - z.x, z.x - b.x1), Math.max(0, b.y0 - z.y, z.y - b.y1)) < 220)) continue;
    const d = Math.hypot(z.x - L.x, z.y - L.y); if (d < bd) { bd = d; best = z; }
  }
  return best;
}
// what he does next: orders first, then repairs, then back to the HQ
function ltNextJob(L) {
  const st = stoneOf(), his = st && st.work;   // Stone's jobs are his
  if (g.orders.some(o => !(his && his.o === o))) { let b = null, bd = 1e9; for (const o of g.orders) { if (his && his.o === o) continue; const d = Math.hypot(o.x - L.x, o.y - L.y); if (d < bd) { bd = d; b = o; } } return { o: b, x: b.x, y: b.y, t: 3 }; }
  const w = (g.wires || []).find(w => w.hp < w.max * 0.6); if (w) return { fix: w, x: w.x, y: w.y + 30, t: 2 };
  const s = g.structs.find(s => s.kind === 'tower' && (s.type === 'pill' || s.type === 'watch' || s.type === 'sniper') && !s.carried && (s.broken || s.hp < s.max * 0.6)); if (s) return { tower: s, x: s.x, y: s.y + 50, t: s.broken ? 5 : 2 };
  // then anything of yours that is badly hurt, in any base: the HQ, gates, walls, towers, base HQs
  if (!g.zombies.some(z => z.hp > 0 && z.type !== 'nest' && Math.hypot(z.x - L.x, z.y - L.y) < 350)) {
    let best = null, bf = 0.6; const take = (f, j) => { if (f < bf) { bf = f; best = j; } };
    if (g.hq.hp > 0) take(g.hq.hp / g.hq.max, { hq: true, x: HQ.x, y: HQ.y + 90, t: 3 });
    for (const gid in g.gates) { const gt = g.gates[gid], Q = GATES[gid]; if (Q && gt.hp > 0 && gateUp(gid)) take(gt.hp / gt.max, { gate: gt, x: Q.inn ? Q.inn[0] : Q.x + Q.w / 2, y: Q.inn ? Q.inn[1] : Q.y + Q.h / 2, t: 2.5 }); }
    for (const id in g.wallHp) { const w = g.wallHp[id], q = SEC[id]; if (q && secLive(q) && g.walls.has(id) && w.hp > 0) { const B = q.ob && obOf(q.ob) || { x0: C.x0, x1: C.x1, y0: C.y0, y1: g.expanded ? EXP_Y1 : C.y1 }, bx = (B.x0 + B.x1) / 2, by = (B.y0 + B.y1) / 2, mx = q.x + q.w / 2, my = q.y + q.h / 2, d = Math.hypot(bx - mx, by - my) || 1; take(w.hp / w.max, { wall: w, x: mx + (bx - mx) / d * 50, y: my + (by - my) / d * 50, t: 2 }); } }
    for (const t of g.structs) if ((t.kind === 'tower' || t.kind === 'bhq') && !t.carried && !t.broken && t.max) take(t.hp / t.max, { tower: t, x: t.x, y: t.y + 60, t: 2.5 });
    if (best) return best;
  }
  if (!ltOn()) return null;
  { const c = coinPile(L, 1000, null, 3); if (c) return { coin: 1, x: c.x, y: c.y, t: 0.01 }; }
  { const b = braceJob(L, false, his && his.brace); if (b) return b; }   // nothing to fix: make the connections and bases stronger
  // pick up loose coins for his war chest
  { const c = coinPile(L, 1000); if (c) return { coin: 1, x: c.x, y: c.y, t: 0.01 }; }
  // torn wire: lay it again where it was
  for (const p of g.wireSpots) if (!fortFull('wire') && g.coins >= fortCost('wire') + 20 && wireOk(p.x, p.y)) { g.wireSpots = g.wireSpots.filter(q => q !== p); if (addOrder('wire', p.x, p.y, true)) return ltNextJob(L); }
  return null;
}
// the LT keeps a war chest from the coins he picks up (up to 600; the rest goes to you)
const LT_CHEST = 600;
// the richest pile of coins near a soldier, away from zombies: { x, y }. They run over it and everything close by flies to them
function coinPile(u, R, box, min = 1) {
  const L = g.coins_.filter(c => !c.fly && c.z <= 2 && Math.hypot(c.x - u.x, c.y - u.y) < R && (!box || gapTo(box, c.x, c.y) < R)); if (L.length < min) return null; let best = null, bv = 0;
  for (let i = 0; i < L.length; i += Math.max(1, Math.floor(L.length / 24))) { const c = L[i]; if (g.zombies.some(z => z.hp > 0 && z.type !== 'nest' && Math.abs(z.x - c.x) < 190 && Math.abs(z.y - c.y) < 190)) continue; let v = 0; for (const q of L) if (Math.abs(q.x - c.x) < 130 && Math.abs(q.y - c.y) < 130) v += q.val; v /= 120 + Math.hypot(c.x - u.x, c.y - u.y); if (v > bv) { bv = v; best = c; } }
  return best && { x: best.x, y: best.y };
}
function ltBank(v) { const L = g.lt, k = Math.min(Math.round(v / 2), Math.max(0, LT_CHEST - (L.chest || 0))); L.chest = (L.chest || 0) + k; g.coins += v - k; sfx('coin'); }
// the busiest place where zombies are at one of your bases: { x, y, n }
function hotSpot() {
  const boxes = [{ x0: C.x0, y0: C.y0, x1: C.x1, y1: g.expanded ? EXP_Y1 : C.y1 }, ...g.obs.map(o => ({ x0: o.x0, y0: o.y0, x1: o.x1, y1: o.y1 }))];
  let best = null;
  for (const b of boxes) { let n = 0, sx = 0, sy = 0; for (const z of g.zombies) { if (z.hp <= 0 || z.type === 'nest') continue; if (Math.hypot(Math.max(0, b.x0 - z.x, z.x - b.x1), Math.max(0, b.y0 - z.y, z.y - b.y1)) < 320) { n += z.type === 'brute' || z.type === 'boss' ? 3 : 1; sx += z.x; sy += z.y; } } if (n && (!best || n > best.n)) best = { x: sx / Math.max(1, n), y: sy / Math.max(1, n), n, b }; }
  if (best) { let k = 0, sx = 0, sy = 0; for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && Math.hypot(Math.max(0, best.b.x0 - z.x, z.x - best.b.x1), Math.max(0, best.b.y0 - z.y, z.y - best.b.y1)) < 320) { k++; sx += z.x; sy += z.y; } best.x = sx / k; best.y = sy / k; }
  return best;
}
// from his war chest he calls the planes, scrambles the gunship and sends the patrol car where the fight is
function ltSupport(L, dt, who = 'LT') {
  if ((L.supT = (L.supT || 0) - dt) > 0) return; L.supT = 1;
  const hs = hotSpot(); if (!hs) { const c = g.car; if (c && c.ltSent && c.st !== 'wreck' && (c.quiet = (c.quiet || 0) + 1) > 15) { c.ltSent = false; carHomeCmd(c); } return; }
  if (g.car) g.car.quiet = 0;
  const say = (t, sub) => { g.banner = { text: t, t: 0, col: '#ffd24a', sub }; };
  if (hs.n >= 12 && g.wave >= 2 && (g.strikeT || 0) <= 0 && L.chest >= strikeCost()) { const c0 = g.coins; g.coins = strikeCost(); if (airstrike()) { L.chest -= strikeCost() - 50; say((who === 'LT' ? '🎖 ' : '★ ') + who + ' CALLS AIR SUPPORT ✈', 'PAID FROM HIS WAR CHEST'); } g.coins = c0; return; }
  if (hs.n >= 6 && roomOn('hangar') && L.chest >= HELI_COST) { const h = g.heli; if (!h || (h.st === 'pad' && h.cd <= 0)) {
    const H = g.heli || (g.heli = Object.assign({ st: 'pad', fuel: heliFuel(), cd: 0, ang: -1.57, spin: 0, rk: 0, gun: 0 }, heliPad()));
    L.chest -= HELI_COST; H.fuel = heliFuel(); H.mode = 'def'; H.st = 'fly'; H.tx = hs.x; H.ty = hs.y; H.orb = 0; g.fx.push({ k: 'pillar', x: hs.x, y: hs.y, t: 0, life: 0.8 }); say((who === 'LT' ? '🎖 ' : '★ ') + who + ' SCRAMBLES THE GUNSHIP 🚁', 'IT GUARDS THE BASE UNDER ATTACK'); return; } }
  const c = g.car; if (c && c.st !== 'wreck' && c.hp > carMax() * 0.4 && (!c.route || c.ltSent) && hs.n >= 4 && (!c.ltSent || Math.hypot(c.tx - hs.x, c.ty - hs.y) > 300)) {
    c.route = [[hs.x, hs.y]]; c.rmode = 'loop'; c.ri = 0; c.rd = 1; c.resume = true; c.st = 'run'; c.tx = hs.x; c.ty = hs.y; c.path = carRoute(c, hs.x, hs.y); c.ltSent = true; c.quiet = 0;
    g.texts.push({ x: L.x, y: L.y - 90, text: '🎖 Patrol car, move up!', t: 0 }); }
}
function updateLt(dt) {
  updateArrivals();
  const L = g.lt; if (!L) return;
  if (ltOn() && (L.hp <= 0 || riding(L)) && helperUp()) ltSupport(L, dt, 'STONE');   // Stone has the radio while the LT is down or away
  if (L.hp <= 0) { if ((L.rt -= dt) <= 0) Object.assign(L, { hp: ltMax(), x: HQ.x - 60, y: HQ.y + 60, st: 'idle', job: null }); return; }
  if (riding(L)) return;
  for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && Math.abs(z.x - L.x) < 26 + z.r && Math.abs(z.y - L.y) < 26 + z.r) L.hp -= (z.dmg || 8) * dt;
  if (L.hp <= 0) { L.rt = 25; L.job = null; L.st = 'idle'; g.texts.push({ x: L.x, y: L.y - 60, text: '🎖 Lieutenant down! Back in 25s' + (helperUp() && ltOn() ? ' · Stone takes over' : ''), t: 0 }); sfx('lose'); return; }
  // fight back
  L.cd -= dt; const z = nearestZombie(L, 300);
  if (z && L.cd <= 0) { L.cd = 0.3; L.ang = Math.atan2(z.y - L.y, z.x - L.x); shoot(L, L.x + Math.cos(L.ang) * 16, L.y - 30, z, (5 + g.wave * 0.8) * (ltOn() ? 1 : 0.5) * (1 + 0.15 * perk('fire')), '#ffd24a'); }
  if (L.st !== 'heal' && ltOn()) ltSupport(L, dt);
  if (g.op && g.op.lead === 'lt') { ltMove(L, dt); return; }
  // defend first: any base, building or part of the defence line under attack pulls him off his jobs
  if (L.st !== 'heal' && (L.dT = (L.dT || 0) - dt) <= 0) { L.dT = 0.5;
    // with building to do he only stops for danger right on top of him, unless the base is really in trouble
    const busy = ltOn() && ((L.job && (L.job.o || L.job.brace)) || g.orders.length > (stoneOf() && stoneOf().work && stoneOf().work.o ? 1 : 0)), bad = g.hq.hp < g.hq.max * 0.5 || g.zombies.filter(z => z.hp > 0 && z.type !== 'nest' && inside(z)).length >= 4;
    L.def = ltThreat(L, busy && !bad ? 170 : ltOn() && !bad ? 900 : 2200); }
  if (L.st !== 'heal' && L.def && L.def.hp > 0) {
    const t = L.def, d = Math.hypot(t.x - L.x, t.y - L.y); L.st = 'defend';
    if (d > 190) { const mv = walkTo(L, t.x, t.y, 210, dt, 14); if (mv != null) { L.walk += dt * 9; if (!z) L.ang = mv; } }
    return;
  } else if (L.st === 'defend') { L.st = 'idle'; L.def = null; }
  if (L.hp < ltMax() * 0.3 && L.st !== 'heal') { L.st = 'heal'; L.job = null; g.texts.push({ x: L.x, y: L.y - 60, text: '🎖 Falling back to patch up', t: 0 }); }
  let tx, ty;
  if (L.st === 'heal') { tx = HQ.x - 60; ty = HQ.y + 60; if (Math.hypot(tx - L.x, ty - L.y) < 20) { L.hp = Math.min(ltMax(), L.hp + ltMax() * 0.15 * dt); if (L.hp >= ltMax() * 0.95) L.st = 'idle'; } }
  else {
    if (L.job && L.job.o && !g.orders.includes(L.job.o)) L.job = null;
    if (L.job && L.job.brace && (!g.walls.has(L.job.brace) || g.orders.length || (L.job.age = (L.job.age || 0) + dt) > 45)) L.job = null;
    if (L.job && L.job.o) { if ((L.job.age = (L.job.age || 0) + dt) > 60) { const o = L.job.o; g.orders = g.orders.filter(q => q !== o); refundOrder(o); (g.badSpots = g.badSpots || []).push({ x: o.x, y: o.y }); g.texts.push({ x: L.x, y: L.y - 90, text: '🎖 Can\'t get there: coins back', t: 0 }); L.job = null; } }
    if (L.job && L.job.coin && (L.job.coin.got || L.job.coin.fly)) L.job = null;
    if (!L.job && (L.think = (L.think || 0) - dt) <= 0) { L.think = 0.5; L.job = ltNextJob(L); L.bt = 0; }
    if (L.job) { tx = L.job.x; ty = L.job.y; } else if (!ltOn() && !g.hero.dead) { tx = g.hero.x - 55; ty = g.hero.y + 35; if (Math.hypot(tx - L.x, ty - L.y) < 60) { tx = L.x; ty = L.y; } } else [tx, ty] = ltPost();
    if (L.job && Math.hypot(tx - L.x, ty - L.y) < 26) {          // on site: build or repair
      L.st = 'build'; L.bt += dt; L.ang = -1.57;
      if (Math.random() < dt * 8) g.fx.push({ k: 'spark', x: L.x + rand(-20, 20), y: L.y - 20, vx: rand(-80, 80), vy: rand(-160, -60), t: 0, life: 0.4 });
      if (L.bt >= L.job.t) {
        const j = L.job; L.job = null; L.st = 'idle';
        if (j.coin) return;
        finishJob(j, '🎖');
      }
      return;
    }
  }
  if (tx != null) { const mv = Math.hypot(tx - L.x, ty - L.y) > 6 ? walkTo(L, tx, ty, 190, dt, 14) : null; if (mv != null) { L.walk += dt * 8; if (!z) L.ang = mv; if (L.st !== 'heal') L.st = 'walk'; } else if (L.st === 'walk') L.st = 'idle'; }
}
function drawLt(cs) {
  const L = g.lt; if (!L || L.hp <= 0) return;
  const m3 = cs !== 1 && window.R3D && R3D.troops;
  upright(L.y, cs, () => {
    if (!m3) drawChar('lt', L.x, L.y, 50, Math.floor(L.walk), L.ang, false, { u: L, gear: 'lt' });
    ctx.font = '900 13px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; const lb = (L.st === 'defend' ? '🎖 LT ⚔' : '🎖 LT') + (ltOn() ? '  ● ' + Math.floor(L.chest || 0) : '') + (squadOrd() !== 'auto' ? '  ' + ORDERS[squadOrd()].ic : ''); ctx.strokeText(lb, L.x, L.y - 70); ctx.fillStyle = L.st === 'defend' ? '#ff9a6a' : '#ffd24a'; ctx.fillText(lb, L.x, L.y - 70);
    bar(L.x, L.y - 62, 40, 5, L.hp / ltMax(), '#ffd24a');
    if (L.st === 'build' && L.job) bar(L.x, L.y - 84, 50, 6, Math.min(1, L.bt / L.job.t), '#7fe8ff');
  });
}
function drawOrders() {
  const t = g.time;
  ctx.save();
  for (const o of g.orders || []) {
    ctx.strokeStyle = 'rgba(127,232,255,' + (0.55 + 0.3 * Math.sin(t * 4)) + ')'; ctx.fillStyle = 'rgba(127,232,255,0.12)'; ctx.lineWidth = 4; ctx.setLineDash([12, 8]); ctx.lineDashOffset = -t * 30;
    if (o.k === 'trench' || o.k === 'wire') { const a = trenchAng(o.x, o.y), L = o.k === 'trench' ? TR_LEN : WIRE_LEN; ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(a); ctx.fillRect(-L / 2, -20, L, 40); ctx.strokeRect(-L / 2, -20, L, 40); ctx.restore(); }
    else { ctx.beginPath(); ctx.ellipse(o.x, o.y, 50, 24, 0, 0, 6.283); ctx.fill(); ctx.stroke(); }
    ctx.setLineDash([]); ctx.font = '26px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText(FORTS[o.k].ic, o.x, o.y + 9);
  }
  ctx.restore();
}
// order mode: tap spots (or one spot for a whole area)
const ordBtns = () => ({ done: { x: W / 2 + 80, y: H - 118, w: 170, h: 52 }, undo: { x: W / 2 - 100, y: H - 118, w: 130, h: 52 } });
function ordTap(p) {
  if (!g.ordAim) return false;
  const B = ordBtns(), inB = b => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.y - b.y) < b.h / 2;
  if (inB(B.done)) { g.ordAim = null; sfx('pay'); return true; }
  if (inB(B.undo)) { const o = g.orders.pop(); if (o) g.coins += o.cost; sfx('pay'); return true; }
  const [x, y] = carWorld(p);
  if (g.ordAim === 'area') { planArea(x, y); g.ordAim = null; } else addOrder(g.ordAim, x, y);
  return true;
}
function drawOrdHUD() {
  if (!g.ordAim) return;
  const B = ordBtns(); ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const btn = (b, col, txt) => { ctx.fillStyle = col; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 14); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 18px system-ui'; ctx.fillText(txt, b.x, b.y + 1); };
  btn(B.undo, '#6a6f78', '↶ UNDO'); btn(B.done, '#2fbf4a', '✔ DONE');
  const t = g.ordAim === 'area' ? '🎖 Tap the area he should fortify' : '🎖 Tap spots for: ' + FORTS[g.ordAim].ic + ' ' + FORTS[g.ordAim].name;
  ctx.font = '900 21px system-ui'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; const f = Math.min(1, (W - 20) / ctx.measureText(t).width); ctx.save(); ctx.translate(W / 2, 200); ctx.scale(f, f); ctx.strokeText(t, 0, 0); ctx.fillStyle = '#7fe8ff'; ctx.fillText(t, 0, 0); ctx.restore();
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
// watchtowers: spot for towers and trenches near them
function watchBoost(p) { for (const s of g.structs) if (s.type === 'watch' && !s.broken && !s.carried && s !== p && Math.hypot(s.x - p.x, s.y - p.y) < 340) return 1.2; return 1; }
// barbed wire across a road: catches zombies, slows and cuts them; it wears down
const WIRE_LEN = 180;
function wireOk(x, y) { return openAt(x, y) && !safeAt(x, y, 60) && roadNear(x, y).d < 200 && !(g.wires || []).some(w => Math.hypot(w.x - x, w.y - y) < 140) && !(g.trenches || []).some(t => Math.hypot(t.x - x, t.y - y) < 140); }
function layWire(x, y) { const m = 150 + 30 * g.wave; (g.wires = g.wires || []).push({ x, y, a: trenchAng(x, y), hp: m, max: m }); g.fx.push({ k: 'pillar', x, y, t: 0, life: 0.9 }); sfx('build'); g.texts.push({ x, y: y - 60, text: '➰ Wire laid', t: 0 }); }
function updateWires(dt) {
  for (const w of g.wires || []) for (const z of g.zombies) {
    if (z.hp <= 0 || z.type === 'nest' || Math.abs(z.x - w.x) > 120 || Math.abs(z.y - w.y) > 120) continue;
    const dx = z.x - w.x, dy = z.y - w.y, u = dx * Math.cos(w.a) + dy * Math.sin(w.a), v = -dx * Math.sin(w.a) + dy * Math.cos(w.a);
    if (Math.abs(u) > WIRE_LEN / 2 + 10 || Math.abs(v) > 26) continue;
    z.slow = Math.max(z.slow || 0, 0.3); hurtZombie(z, (2 + g.wave * 0.4) * dt); w.hp -= (z.dmg || 8) * (z.type === 'brute' || z.giant ? 1.2 : 0.25) * soften(w) * dt;
  }
  if (g.wires && g.wires.some(w => w.hp <= 0)) { for (const w of g.wires) if (w.hp <= 0) { g.texts.push({ x: w.x, y: w.y - 40, text: 'Wire torn down', t: 0 }); (g.wireSpots = g.wireSpots || []).push({ x: w.x, y: w.y }); } g.wires = g.wires.filter(w => w.hp > 0); }
}
function drawWires() {
  for (const w of g.wires || []) {
    ctx.save(); ctx.translate(w.x, w.y); ctx.rotate(w.a); ctx.globalAlpha = 0.5 + 0.5 * w.hp / w.max;
    ctx.fillStyle = '#5a4a3a'; for (const k of [-WIRE_LEN / 2, 0, WIRE_LEN / 2]) ctx.fillRect(k - 3, -14, 6, 28);
    ctx.strokeStyle = '#9aa0a8'; ctx.lineWidth = 2;
    for (const off of [-8, 0, 8]) { ctx.beginPath(); for (let k = -WIRE_LEN / 2; k <= WIRE_LEN / 2; k += 4) { const yy = off + Math.sin(k * 0.35) * 7; k === -WIRE_LEN / 2 ? ctx.moveTo(k, yy) : ctx.lineTo(k, yy); } ctx.stroke(); }
    ctx.restore();
  }
}
// ---------- war: dogs, searchlights and night, weather, the region's mutant king ----------
const WX_NAME = { storm: '⛈ THUNDERSTORM: LIGHTNING STRIKES THE HORDE', sand: '🌪 SANDSTORM: TOWERS SEE 25% LESS FAR', snow: '❄ BLIZZARD: EVERYONE MOVES SLOWER', toxic: '☣ TOXIC RAIN: IT EATS AT YOUR WALLS' };
const wx = k => !!(g.wx && g.wx.k === k && g.inWave);
const dogMax = () => 70 + 12 * g.wave;
function addDogs(x, y) { g.dogs = g.dogs || []; for (let i = 0; i < 3; i++) g.dogs.push({ x: x + i * 20 - 20, y: y + 30, hx: x, hy: y, hp: dogMax(), st: 'home', cd: 0, walk: 0, ang: 0, rt: 0, noLight: true, i }); }
function updateDogs(dt) {
  for (const d of g.dogs || []) {
    if (d.hp <= 0) { if ((d.rt -= dt) <= 0) Object.assign(d, { hp: dogMax(), x: d.hx, y: d.hy + 30 }); continue; }
    // hunt: runners, exploders and spitters first, anything else that comes near the base after
    if ((d.think = (d.think || 0) - dt) <= 0) { d.think = 0.4;
      let best = null, bv = 1e9; for (const z of g.zombies) { if (z.hp <= 0 || z.type === 'nest' || z.giant) continue; const dh = Math.hypot(z.x - d.hx, z.y - d.hy); if (dh > 700) continue; const v = Math.hypot(z.x - d.x, z.y - d.y) * (z.type === 'runner' || z.type === 'exploder' || z.type === 'spitter' ? 0.4 : 1) * (z.type === 'brute' || z.type === 'boss' ? 3 : 1); if (v < bv) { bv = v; best = z; } }
      d.tgt = best; }
    const z = d.tgt && d.tgt.hp > 0 ? d.tgt : null, tx = z ? z.x : d.hx + (d.i - 1) * 30, ty = z ? z.y : d.hy + 40, dx = tx - d.x, dy = ty - d.y, dd = Math.hypot(dx, dy);
    if (dd > (z ? 22 + z.r : 8)) { const mv = walkTo(d, tx, ty, z ? 250 : 160, dt, 12); if (mv != null) { d.ang = mv; d.walk += dt * 14; } }
    else if (z && (d.cd -= dt) <= 0) { d.cd = 0.45; hurtZombie(z, 7 + g.wave * 0.9, d); z.slow = 0.5; }
    for (const q of g.zombies) if (q.hp > 0 && q.type !== 'nest' && Math.abs(q.x - d.x) < 30 + q.r && Math.abs(q.y - d.y) < 30 + q.r) d.hp -= (q.dmg || 8) * 0.6 * dt;
    if (d.hp <= 0) { d.rt = 15; g.texts.push({ x: d.x, y: d.y - 40, text: '🐕 back in 15s', t: 0 }); }
  }
}
function drawDog(d) {
  if (VEHS.dog_body) { ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(d.x + 2, d.y + 2, 20, 8, 0, 0, 6.283); ctx.fill(); vehFrame('dog_body', ((dirOf(d.ang, 8) % 8 + 8) % 8) * 4 + Math.floor(Math.abs(d.walk || 0) / 1.571) % 4, d.x, d.y); if (d.hp < dogMax()) bar(d.x, d.y - 42, 30, 4, d.hp / dogMax(), '#5bea4a'); return; }
  ctx.save(); ctx.translate(d.x, d.y); const f = Math.cos(d.ang) < 0 ? -1 : 1; ctx.scale(f, 1);
  const st = Math.sin(d.walk) * 5;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 0, 20, 6, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#3a2614'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (const [lx, o] of [[-11, st], [-6, -st], [8, -st], [13, st]]) { ctx.beginPath(); ctx.moveTo(lx, -14); ctx.lineTo(lx + o * 0.6, 0); ctx.stroke(); }
  ctx.fillStyle = '#8a5a2a'; ctx.beginPath(); ctx.ellipse(0, -18, 17, 8, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#2a2a2a'; ctx.fillRect(-6, -26, 12, 4);                                       // vest
  ctx.fillStyle = '#7a4a20'; ctx.beginPath(); ctx.ellipse(17, -26, 8, 6, -0.3, 0, 6.283); ctx.fill(); ctx.fillStyle = '#5a3414'; ctx.beginPath(); ctx.moveTo(14, -31); ctx.lineTo(18, -38); ctx.lineTo(20, -30); ctx.fill();
  ctx.fillStyle = '#111'; ctx.fillRect(23, -27, 3, 3);
  ctx.strokeStyle = '#8a5a2a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-16, -20); ctx.lineTo(-24, -28 + st * 0.4); ctx.stroke();
  ctx.restore();
  if (d.hp < dogMax()) bar(d.x, d.y - 46, 30, 4, d.hp / dogMax(), '#5bea4a');
}
function drawDogs(cs) { for (const d of g.dogs || []) if (d.hp > 0) upright(d.y, cs, () => drawDog(d)); }
function drawKennel(x, y, ghost) {
  if (VEHS.kennel_body) { ctx.save(); if (ghost) ctx.globalAlpha *= 0.45; ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 8, y - 4, 50, 24, 0, 0, 6.283); ctx.fill(); vehFrame('kennel_body', 0, x, y - 12); ctx.fillStyle = '#2a2016'; ctx.font = '900 9px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('K-9', x, y - 40); ctx.restore(); return; }
  ctx.save(); if (ghost) ctx.globalAlpha *= 0.45;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 4, y - 2, 50, 16, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#7a5230'; ctx.fillRect(x - 40, y - 46, 80, 46); ctx.fillStyle = '#5a3a20'; ctx.beginPath(); ctx.moveTo(x - 50, y - 44); ctx.lineTo(x, y - 80); ctx.lineTo(x + 50, y - 44); ctx.fill();
  ctx.fillStyle = '#1a1208'; ctx.beginPath(); ctx.arc(x, y - 18, 16, Math.PI, 0); ctx.fillRect(x - 16, y - 18, 32, 18); ctx.fill();
  ctx.fillStyle = '#ffd24a'; ctx.font = '900 12px system-ui'; ctx.textAlign = 'center'; ctx.fillText('K-9', x, y - 52);
  ctx.restore();
}
// sniper nest, mortar pit and searchlight (2D view)
const CAMP = { sniper: 'snest', watch: 'wtower', mortar: 'mortar', pill: 'pillbox' };
function drawCampTower(s, ghost) {
  const n = CAMP[s.type], x = s.x, y = s.y - 8, a = s.aim == null ? s.ang || -1.57 : s.aim, kick = ghost ? 0 : s.kick || 0, k = ghost ? 1 : easeBack(Math.min(1, (s.pop || 1) / 0.45));
  ctx.save(); if (ghost) ctx.globalAlpha *= 0.45; ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 7, y + 6, s.type === 'pill' ? 68 : s.type === 'mortar' ? 58 : 46, s.type === 'pill' ? 38 : s.type === 'mortar' ? 32 : 26, 0, 0, 6.283); ctx.fill();
  const gun = () => vehFrame('pillbox_gun', dirOf(a, 16), x - Math.cos(a) * kick * 4, y - Math.sin(a) * kick * 2, k), away = Math.sin(a) < -0.25;
  if (s.type === 'pill' && away) gun();
  vehFrame(n + '_body', 0, x, y, k);
  if (s.type === 'mortar') { const back = Math.sin(a) < 0; if (!back) drawChar('soldier3', x - 26, y - 4, 40, 0, a, false); vehFrame('mortar_gun', dirOf(a, 16), x, y + kick * 3, k); drawChar('soldier1', x + 28, y + 12, 40, 0, a, false); if (back) drawChar('soldier3', x - 28, y + 14, 40, 0, a, false); }
  else if (s.type === 'pill') { if (!away) gun(); }
  else { const w = s.type === 'watch', h = (w ? 128 : 80) * 0.82 * k; drawChar(w ? 'soldier4' : 'soldier2', x, y - h + 8, 42, 0, a, false, { u: s }); if (!w) { ctx.strokeStyle = '#1a1a16'; ctx.lineWidth = 3.4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * kick * 5, y - h - 10); ctx.lineTo(x + Math.cos(a) * (44 - kick * 5), y - h - 10 + Math.sin(a) * 22); ctx.stroke(); } vehFrame(n + '_front', 0, x, y, k); }
  if (s.type === 'sniper' && g.night && !ghost) { ctx.save(); ctx.translate(x + 24, y - 66); ctx.rotate(s.beamA == null ? a : s.beamA); ctx.fillStyle = '#2a2d33'; ctx.fillRect(-8, -7, 16, 14); ctx.fillStyle = '#fff6c0'; ctx.fillRect(7, -6, 5, 12); ctx.restore(); }
  ctx.restore();
  if (!ghost && s.lvl > 1) for (let i = 0; i < s.lvl - 1; i++) { ctx.fillStyle = '#ffcc33'; ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 1.5; star(s.x - (s.lvl - 2) * 9 + i * 18, s.y + 26, 7); }
}
function drawWarTower(s, ghost) {
  if (VEHS.dog_body && CAMP[s.type]) return drawCampTower(s, ghost);
  ctx.save(); if (ghost) ctx.globalAlpha *= 0.45;
  else { const p = easeBack(Math.min(1, (s.pop || 1) / 0.45)); ctx.translate(s.x, s.y); ctx.scale(p, p); ctx.translate(-s.x, -s.y); }
  const x = s.x, y = s.y, a = s.aim == null ? s.ang || -1.57 : s.aim, kick = ghost ? 0 : s.kick || 0;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 4, y - 2, 46, 17, 0, 0, 6.283); ctx.fill();
  if (s.type === 'sniper') {
    ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 7; for (const lx of [-30, 30]) { ctx.beginPath(); ctx.moveTo(x + lx, y); ctx.lineTo(x + lx * 0.6, y - 92); ctx.stroke(); }
    ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x - 28, y - 10); ctx.lineTo(x + 20, y - 80); ctx.moveTo(x + 28, y - 10); ctx.lineTo(x - 20, y - 80); ctx.stroke();
    ctx.fillStyle = '#7a5230'; ctx.fillRect(x - 36, y - 100, 72, 12);
    ctx.fillStyle = '#b8a070'; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(x - 27 + i * 18, y - 104, 10, 6, 0, 0, 6.283); ctx.fill(); }
    drawChar('soldier2', x, y - 100, 40, 0, a, false);
    if (g.night && !ghost) { ctx.save(); ctx.translate(x + 26, y - 108); ctx.rotate(s.beamA == null ? a : s.beamA); ctx.fillStyle = '#2a2d33'; ctx.fillRect(-7, -7, 16, 14); ctx.fillStyle = '#fff6c0'; ctx.fillRect(8, -6, 4, 12); ctx.restore(); }
    ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * kick * 4, y - 116); ctx.lineTo(x + Math.cos(a) * 46, y - 116 + Math.sin(a) * 10); ctx.stroke();
  } else if (s.type === 'mortar') {
    ctx.fillStyle = '#b8a070'; for (let i = 0; i < 10; i++) { const t = i / 10 * 6.283; ctx.beginPath(); ctx.ellipse(x + Math.cos(t) * 40, y - 8 + Math.sin(t) * 16, 13, 8, 0, 0, 6.283); ctx.fill(); }
    ctx.fillStyle = '#4b5a2a'; ctx.beginPath(); ctx.ellipse(x, y - 8, 26, 10, 0, 0, 6.283); ctx.fill();
    ctx.save(); ctx.translate(x, y - 14); ctx.rotate(-1.2 + Math.cos(a) * 0.25); ctx.fillStyle = '#2b3418'; ctx.fillRect(-4 - kick * 3, -6, 46, 12); ctx.restore();
    drawChar('soldier3', x - 34, y - 6, 38, 0, a, false); drawChar('soldier1', x + 30, y - 2, 38, 0, a, false);
  } else if (s.type === 'pill') {
    ctx.fillStyle = '#8d8f93'; ctx.beginPath(); ctx.ellipse(x, y - 6, 48, 20, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#a8aaae'; ctx.beginPath(); ctx.ellipse(x, y - 22, 44, 30, 0, Math.PI, 0); ctx.fill(); ctx.fillRect(x - 44, y - 22, 88, 16);
    ctx.fillStyle = '#6d6f73'; ctx.beginPath(); ctx.ellipse(x, y - 46, 30, 10, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#1a1a1a'; ctx.fillRect(x - 30, y - 26, 60, 7);
    ctx.strokeStyle = '#222'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 18, y - 22 + Math.sin(a) * 6); ctx.lineTo(x + Math.cos(a) * (44 - kick * 5), y - 22 + Math.sin(a) * 14); ctx.stroke();
  } else if (s.type === 'watch') {
    ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 7; for (const lx of [-32, 32]) { ctx.beginPath(); ctx.moveTo(x + lx, y); ctx.lineTo(x + lx * 0.55, y - 150); ctx.stroke(); }
    ctx.lineWidth = 4; for (const h of [40, 90]) { ctx.beginPath(); ctx.moveTo(x - 30 + h * 0.08, y - h + 30); ctx.lineTo(x + 26 - h * 0.06, y - h - 20); ctx.moveTo(x + 30 - h * 0.08, y - h + 30); ctx.lineTo(x - 26 + h * 0.06, y - h - 20); ctx.stroke(); }
    ctx.fillStyle = '#7a5230'; ctx.fillRect(x - 30, y - 158, 60, 10); ctx.fillStyle = '#6a4626'; ctx.fillRect(x - 30, y - 178, 60, 20);
    drawChar('soldier4', x, y - 158, 34, 0, a, false);
    ctx.fillStyle = '#4a3a2a'; ctx.beginPath(); ctx.moveTo(x - 40, y - 196); ctx.lineTo(x, y - 222); ctx.lineTo(x + 40, y - 196); ctx.fill();
  } else {
    ctx.fillStyle = '#5a5f68'; ctx.fillRect(x - 5, y - 96, 10, 96); ctx.fillRect(x - 24, y - 6, 48, 6);
    ctx.save(); ctx.translate(x, y - 104); ctx.rotate(a); ctx.fillStyle = '#2a2d33'; ctx.fillRect(-12, -13, 30, 26); ctx.fillStyle = g.night ? '#fff6c0' : '#d8d8c0'; ctx.fillRect(16, -11, 5, 22); ctx.restore();
  }
  if (!ghost && s.lvl > 1) for (let i = 0; i < s.lvl - 1; i++) { ctx.fillStyle = '#ffcc33'; ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 1.5; star(x - (s.lvl - 2) * 9 + i * 18, y + 14, 7); }
  ctx.restore();
}
// searchlights hunt: each one swings to the biggest pack still in the dark, and no two follow the same pack
const lightLen = s => 850 + 100 * ((s.lvl || 1) - 1);
const sniperLen = s => TOWER.sniper.range + 15 * ((s.lvl || 1) - 1) + 60;
const beamers = () => g.structs.filter(s => s.kind === 'tower' && !s.broken && !s.carried && (s.type === 'light' || s.type === 'sniper'));
function huntDark(s, len) {
  const others = beamers().filter(o => o !== s && o.tgt && o.tgt.hp > 0), C_ = []; let best = null, bv = 0;
  for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && Math.hypot(z.x - s.x, z.y - s.y) < len - 40) C_.push(z);
  for (let i = 0, st = Math.max(1, Math.floor(C_.length / 40)); i < C_.length; i += st) {
    const z = C_[i]; let v = 0;
    if (s.type === 'sniper') v = z.hp * (z.giant ? 3 : 1) + (z.type === 'exploder' ? 400 : 0);   // a sniper's lamp looks for the toughest one
    else for (const q of C_) if (Math.abs(q.x - z.x) < 130 && Math.abs(q.y - z.y) < 130) v += q.lamp ? 0.25 : 1;   // lamp: some other light already shows it
    if (z === s.tgt) v *= 1.5; if (others.some(o => Math.hypot(o.tgt.x - z.x, o.tgt.y - z.y) < 170)) v *= 0.35;
    if (v > bv) { bv = v; best = z; }
  }
  return best;
}
function lightAim(s, dt, len = lightLen(s)) {
  if ((s.scanT = (s.scanT || 0) - dt) <= 0 || (s.tgt && s.tgt.hp <= 0)) { s.scanT = 0.6; s.tgt = huntDark(s, len); }
  if (s.beamA == null) s.beamA = -1.57;
  const want = s.tgt ? Math.atan2(s.tgt.y - s.y, s.tgt.x - s.x) : s.beamA + 0.6;
  s.beamA = lerpAngle(s.beamA, want, Math.min(1, dt * (s.tgt ? 6 : 0.8))); if (s.type === 'light') s.aim = s.ang = s.beamA;
}
let LGT = null;
function lights() {
  if (LGT && LGT.g === g && LGT.t === g.time) return LGT.L;
  const L = [], h = g.hero; LGT = { g, t: g.time, L };
  if (!h.dead) L.push({ x: h.x, y: h.y, r: 290 });
  if (g.lt && g.lt.hp > 0) L.push({ x: g.lt.x, y: g.lt.y, r: 220 });
  L.push({ x: HQ.x, y: HQ.y, r: 340 });
  for (const s of g.structs) {
    if (s.broken || s.carried) continue;
    if (s.kind === 'tower' && s.type === 'light') L.push({ x: s.x, y: s.y, r: 230, beam: { a: s.beamA == null ? -1.57 : s.beamA, len: lightLen(s), w: 0.4 } });
    else if (s.kind === 'tower' && s.type === 'sniper') L.push({ x: s.x, y: s.y, r: 170, beam: { a: s.beamA == null ? -1.57 : s.beamA, len: sniperLen(s), w: 0.15 } });
    else if (s.kind === 'tower' && s.type === 'watch') L.push({ x: s.x, y: s.y, r: 420 });
    else if (s.kind === 'tower') L.push({ x: s.x, y: s.y, r: 150 });
    else if (s.kind === 'bhq') L.push({ x: s.x, y: s.y, r: 300 });
  }
  if (g.car && g.car.st !== 'wreck') L.push({ x: g.car.x, y: g.car.y, r: 240, beam: { a: g.car.ang, len: 420, w: 0.35 } });
  for (const c of g.bcars || []) if (c.st !== 'wreck') L.push({ x: c.x, y: c.y, r: 220 });
  if (g.heli && g.heli.st !== 'pad') L.push({ x: g.heli.x, y: g.heli.y, r: 330 });
  for (const w of g.wing || []) if (w.st !== 'away') L.push({ x: w.x, y: w.y, r: 330 });
  // floodlights on every base with power, lanterns in the trenches and at the checkpoints
  for (const o of g.obs) if (o.on) L.push({ x: (o.x0 + o.x1) / 2, y: (o.y0 + o.y1) / 2, r: Math.hypot(o.x1 - o.x0, o.y1 - o.y0) / 2 + 130 });
  for (const t of g.trenches || []) L.push({ x: t.x, y: t.y, r: 260 });
  for (const q of SECTIONS) if (q.cp && g.walls.has(q.id)) L.push({ x: q.x + q.w / 2, y: q.y + q.h / 2, r: 240 });
  for (const f of g.fx) if (f.k === 'boom' && f.t < 0.5) L.push({ x: f.x, y: f.y, r: 200 });
  return L;
}
function updateNightLit() {
  if (!g.night) return;
  const L = lights();
  for (const z of g.zombies) {
    if (z.hp <= 0) continue; let on = z.type === 'nest', lamp = on;
    for (const l of L) { if (on && lamp) break; const dx = z.x - l.x, dy = z.y - l.y, d = Math.hypot(dx, dy); if (d < l.r) on = lamp = true; else if (l.beam && d < l.beam.len && Math.abs(angDiff(Math.atan2(dy, dx), l.beam.a)) < l.beam.w) on = true; }
    // once spotted, everyone keeps track of it for a moment after the light moves on
    if (on) z.litT = g.time + 1.5; z.lamp = lamp; z.lit = on || z.litT > g.time;
  }
}
const TINT_AT = [[0, 0], [4.4, 0], [5.6, 1], [7.8, 0], [16.4, 0], [18.7, 1], [20.4, 0], [24, 0]];
function drawNight(ox, oy, cs) {
  const h = hourOf(g.clock || 9), tint = ramp(TINT_AT, h), plan = g.pick || g.dig ? 0.3 : 1, D = (g.dark || 0) * plan; if (g.clock == null || state === 'fly') return;
  // the colour of the light: gold and orange in the evening, pink and pale blue at dawn
  if (tint > 0.02) { const gr = ctx.createLinearGradient(h < 12 ? 0 : W, 0, h < 12 ? W : 0, H * 0.7), am = h < 12; gr.addColorStop(0, am ? 'rgba(255,170,150,' + 0.26 * tint * plan + ')' : 'rgba(255,140,40,' + 0.32 * tint * plan + ')'); gr.addColorStop(1, am ? 'rgba(120,150,230,' + 0.16 * tint * plan + ')' : 'rgba(150,60,120,' + 0.2 * tint * plan + ')'); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); }
  if (D < 0.02) return;
  const c = g.nightC || (g.nightC = document.createElement('canvas'));
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const x = c.getContext('2d'), S = (wx_, wy_) => [(wx_ - ox) * ZOOM, (wy_ - oy) * ZOOM * cs];
  x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H); { const k = clamp(D / 0.8, 0, 1), moon = fullMoon(g.wave); x.fillStyle = 'rgba(' + [Math.round(44 - (moon ? 30 : 40) * k), Math.round(20 - (moon ? 0 : 12) * k), Math.round(48 - (moon ? 2 : 22) * k)] + ',' + D + ')'; } x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'destination-out';
  const vis = lights().filter(l => { const m = Math.max(l.r, l.beam ? l.beam.len : 0); return l.x + m > ox && l.x - m < ox + W / ZOOM && l.y + m > oy && l.y - m < oy + H / ZOOM / cs; });
  for (const l of vis) {
    const [sx, sy] = S(l.x, l.y), r = l.r * ZOOM, gr = x.createRadialGradient(sx, sy, r * 0.3, sx, sy, r);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.save(); x.translate(sx, sy); x.scale(1, cs); x.translate(-sx, -sy); x.beginPath(); x.arc(sx, sy, r, 0, 6.283); x.fill(); x.restore();
    if (l.beam) { const b = l.beam, [ex1, ey1] = S(l.x + Math.cos(b.a - b.w) * b.len, l.y + Math.sin(b.a - b.w) * b.len), [ex2, ey2] = S(l.x + Math.cos(b.a + b.w) * b.len, l.y + Math.sin(b.a + b.w) * b.len), [mx, my] = S(l.x + Math.cos(b.a) * b.len, l.y + Math.sin(b.a) * b.len);
      const lg = x.createLinearGradient(sx, sy, mx, my); lg.addColorStop(0, 'rgba(0,0,0,0.95)'); lg.addColorStop(0.8, 'rgba(0,0,0,0.85)'); lg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = lg; x.beginPath(); x.moveTo(sx, sy); x.lineTo(ex1, ey1); x.lineTo(ex2, ey2); x.closePath(); x.fill(); }
  }
  ctx.drawImage(c, 0, 0, W, H);
  // a warm haze in the beams, once it is dark enough to see them
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = clamp((D - 0.15) * 2, 0, 1);
  for (const l of vis) if (l.beam) { const b = l.beam, [sx, sy] = S(l.x, l.y), [ex1, ey1] = S(l.x + Math.cos(b.a - b.w) * b.len, l.y + Math.sin(b.a - b.w) * b.len), [ex2, ey2] = S(l.x + Math.cos(b.a + b.w) * b.len, l.y + Math.sin(b.a + b.w) * b.len); ctx.fillStyle = b.w < 0.2 ? 'rgba(255,235,150,0.16)' : 'rgba(255,240,170,0.11)'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex1, ey1); ctx.lineTo(ex2, ey2); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}
// weather
function updateWeather(dt) {
  const w = g.wx; if (!w || !g.inWave) return; w.t += dt;
  if (w.k === 'toxic') for (const id in g.wallHp) { const q = g.wallHp[id]; if (q.hp > 1) q.hp = Math.max(1, q.hp - q.max * 0.004 * dt); }
  if (w.k === 'storm' && (w.bolt -= dt) <= 0) {           // lightning hits the horde near you
    w.bolt = rand(2, 4); const h = g.hero, zs = g.zombies.filter(z => z.hp > 0 && z.type !== 'nest' && Math.abs(z.x - h.x) < 700 && Math.abs(z.y - h.y) < 900);
    if (zs.length) { const z = zs[Math.floor(Math.random() * zs.length)]; g.bolts.push(bolt(z.x + rand(-40, 40), z.y - 900, z.x, z.y - 10)); for (const o of g.zombies) if (o.hp > 0 && o.type !== 'nest' && Math.hypot(o.x - z.x, o.y - z.y) < 90) hurtZombie(o, 30 + g.wave * 4); boom(z.x, z.y, 90); g.flashT = 0.15; sfx('zap'); }
  }
  g.flashT = Math.max(0, (g.flashT || 0) - dt);
}
function drawWeather() {
  const w = g.wx; if (!w || !g.inWave) return;
  const t = g.time, n = w.k === 'snow' ? 110 : w.k === 'sand' ? 90 : 140;
  ctx.save();
  if (w.k === 'sand') { ctx.fillStyle = 'rgba(200,150,80,0.22)'; ctx.fillRect(0, 0, W, H); }
  if (w.k === 'toxic') { ctx.fillStyle = 'rgba(90,160,40,0.10)'; ctx.fillRect(0, 0, W, H); }
  if (w.k === 'storm') { ctx.fillStyle = 'rgba(20,30,50,0.18)'; ctx.fillRect(0, 0, W, H); if (g.flashT > 0) { ctx.fillStyle = 'rgba(255,255,255,' + g.flashT * 3 + ')'; ctx.fillRect(0, 0, W, H); } }
  for (let i = 0; i < n; i++) {
    const r1 = (i * 9301 + 49297) % 233280 / 233280, r2 = (i * 4271 + 1237) % 1000 / 1000;
    if (w.k === 'snow') { const x = (r1 * W + Math.sin(t + i) * 30 + t * 20) % W, y = (r2 * H + t * (40 + r1 * 40)) % H; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(x, y, 1.5 + r2 * 2, 0, 6.283); ctx.fill(); }
    else if (w.k === 'sand') { const x = (r1 * W + t * (300 + r2 * 200)) % (W + 60) - 30, y = r2 * H; ctx.strokeStyle = 'rgba(230,190,120,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 26, y + 3); ctx.stroke(); }
    else { const x = (r1 * W + t * 60) % W, y = (r2 * H + t * (700 + r1 * 300)) % H; ctx.strokeStyle = w.k === 'toxic' ? 'rgba(150,255,90,0.55)' : 'rgba(180,200,255,0.45)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 16); ctx.stroke(); }
  }
  ctx.restore();
}
// the mutant king: when the region's last nest falls, it crawls out of it and must die before the map is clear
function spawnKing(x, y) {
  g.kingSpawned = true; const z = spawnZombie('boss', { x, y });
  if (!z) return; const m = 6 + 2 * rk(); Object.assign(z, { giant: true, hp: z.hp * m, max: z.max * m, w: 175, r: 56, dmg: z.dmg * 2, sp: 30, slamT: 5, callT: 8 });
  g.banner = { text: '☠ THE MUTANT KING RISES ☠', t: 0, col: '#ff4a6a', sub: 'KILL IT TO CLEAR THE REGION' }; g.shake = 0.6; sfx('boom');
  if (g.region === 4) tellStory('king4'); else if (g.region === 1) tellStory('king');
}
function updateKing(dt) {
  for (const z of g.zombies) {
    if (!z.giant || z.hp <= 0) continue;
    if ((z.slamT -= dt) <= 0) {                     // ground slam: hurts everything around it
      z.slamT = 6; boom(z.x, z.y, 220); g.shake = Math.max(g.shake, 0.4); sfx('boom');
      const hit = (p, d) => Math.hypot(p.x - z.x, p.y - z.y) < d;
      for (const s of g.soldiers) if (s.hp > 0 && hit(s, 230)) s.hp -= 60 + g.wave * 4;
      for (const d of g.dogs || []) if (d.hp > 0 && hit(d, 230)) d.hp -= 80;
      if (!g.hero.dead && hit(g.hero, 230)) g.hero.hp -= 25;
      for (const s of g.structs) if (s.kind === 'tower' && !s.broken && hit(s, 240)) { s.hp -= 70; s.hitT = 0.2; if (s.hp <= 0) towerBroken(s); }
      for (const id in g.wallHp) { const q = SEC[id], w = g.wallHp[id]; if (q && Math.hypot(q.x + q.w / 2 - z.x, q.y + q.h / 2 - z.y) < 260) w.hp = Math.max(1, w.hp - w.max * 0.25); }
    }
    if ((z.callT -= dt) <= 0) { z.callT = 11; for (let i = 0; i < 5 + rk() * 2; i++) { spawnZombie('runner'); } g.texts.push({ x: z.x, y: z.y - 200, text: 'RAAAWR!', t: 0 }); }
  }
}
function drawKingBar() {
  const z = g.zombies.find(q => q.giant && q.hp > 0); if (!z) return;
  ctx.save(); const x = 60, y = 128, w = W - 120;
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, x - 4, y - 4, w + 8, 26, 8); ctx.fill(); ctx.fillStyle = '#b02a4a'; rr(ctx, x, y, w * z.hp / z.max, 18, 6); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '900 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('☠ MUTANT KING', W / 2, y + 9); ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function updateWar(dt) { updateDoors(dt); updateChecks(dt); updateFolk(dt); updateAreas(dt); updateFortNet(dt); updateLt(dt); updateForts(dt); updateTrenches(dt); updateWires(dt); updateDigs(dt); updateDogs(dt); updateWeather(dt); updateKing(dt); if ((g.litT = (g.litT || 0) - dt) <= 0) { g.litT = 0.2; updateNightLit(); } }
// ---------- main update ----------
function update(dt) {
  g.time += dt;
  updateWaves(dt);
  updateHero(dt);
  updateSoldiers(dt); heroRepair(dt);
  updateStructs(dt);
  updateZombies(dt);
  updateWar(dt);
  updateGear(dt);
  updateMissiles(dt);
  updateStrike(dt);
  updateGlobs(dt);
  updateNests(dt);
  updateCoins(dt);
  updatePads(dt);
  for (const t of g.tracers) t.t += dt; g.tracers = g.tracers.filter(t => t.t < 0.07);
  for (const b of g.bolts) b.t += dt; g.bolts = g.bolts.filter(b => b.t < 0.14);
  for (const a of g.arcs) a.t += dt; g.arcs = g.arcs.filter(a => a.t < a.dur);
  for (const f of g.fx) { f.t += dt; if (f.k === 'spark') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 600 * dt; } else if (f.k === 'shell') { if (f.z > 0) { f.x += f.vx * dt; f.y += f.vy * dt; f.vz -= 900 * dt; f.z = Math.max(0, f.z + f.vz * dt); f.rot += dt * 20; } } } g.fx = g.fx.filter(f => f.t < f.life);
  for (const c of g.corpses) c.t += dt; g.corpses = g.corpses.filter(c => c.t < 2.2);
  for (const t of g.texts) t.t += dt; g.texts = g.texts.filter(t => t.t < 1.3);
  if (g.banner) { g.banner.t += dt; if (g.banner.t > 2.2) g.banner = null; }
  g.shake = Math.max(0, g.shake - dt); g.bump = Math.max(0, g.bump - dt);
  g.shown += (g.coins - g.shown) * Math.min(1, dt * 14); if (Math.abs(g.coins - g.shown) < 0.5) g.shown = g.coins;
  g.hq.hitT -= dt;
  g.hq.gunT = (g.hq.gunT || 0) - dt;
  if (g.hq.gunT <= 0 && !g.over) { const z = nearestZombie({ x: HQ.x, y: HQ.y - 40 }, 260); if (z) { g.hq.gunT = 0.25; hurtZombie(z, 3 + g.wave * 0.4); g.tracers.push({ x0: HQ.x, y0: HQ.y - 95, x1: z.x, y1: z.y - z.w * 0.55, t: 0, col: '#9ef' }); } }
  for (const k in g.wallPop) g.wallPop[k] += dt;
  followCam(dt);
}
function gameOver() {
  if (g.over) return;
  g.over = true; clearRun(); g.hq.hp = 0; boom(HQ.x, HQ.y, 220); sfx('lose');
  const best = Math.max(save.best || 0, g.wave); save.best = best; keepBest(); persist();
  setTimeout(() => {
    state = 'over';
    document.getElementById('loseText').textContent = 'You held out to wave ' + g.wave + '. Best: wave ' + best + '.';
    show('lose');
  }, TEST ? 0 : 1200);
}

// ---------- camera ----------
const viewW = () => W / ZOOM, viewHh = () => H / ZOOM;
function camTarget() {
  const h = g.hero, x = h.dead ? HQ.x : h.x, y = h.dead ? HQ.y : h.y;
  return { x: clamp(x - viewW() / 2, MX0, MX1 - viewW()), y: clamp(y - viewHh() * 0.52, MY0, MY1 - viewHh() / (window.R3D && R3D.ok ? R3D.cos : 1)) };
}
function snapCam() { const t = camTarget(); g.cam.x = t.x; g.cam.y = t.y; }
function followCam(dt) { const t = camTarget(), k = Math.min(1, dt * 6); g.cam.x += (t.x - g.cam.x) * k; g.cam.y += (t.y - g.cam.y) * k; }

// ---------- background (drawn once) ----------
let bg = null, scenery = [], chevrons = [], sceneryVer = 0;
// trees and rocks under a new or bigger base are cleared away
function clearScenery(B) { const n = scenery.length; scenery = scenery.filter(t => !(t.x > B.x0 - 40 && t.x < B.x1 + 40 && t.y > B.y0 - 20 && t.y < B.y1 + 90)); if (scenery.length !== n) sceneryVer++; }
function resetScenery() { scenery = []; sceneryVer++; }
function pathPoints(P, step) {
  const out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, ay] = P[i], [bx, by] = P[i + 1], L = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax);
    for (let d = (i ? 0 : step); d < L; d += step) out.push({ x: ax + (bx - ax) * d / L, y: ay + (by - ay) * d / L, a });
  }
  return out;
}
function distToPath(x, y, all) {
  let best = 1e9;
  for (const e of EDGES) {
    if (!all && !edgeOn(e)) continue;
    const P = e.pts;
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, ay] = P[i], [bx, by] = P[i + 1], dx = bx - ax, dy = by - ay;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
  }
  return best;
}
// each region is a new place: its own ground, roads, plants, and home base sites
const THEMES = [
  { name: 'GREEN VALLEY', grass: '#5b8a3c', edge: '#4a7432', patch: ['rgba(40,80,30,0.10)', 'rgba(150,190,90,0.08)'], blade: ['rgba(35,70,25,0.45)', 'rgba(170,210,110,0.35)'], road: ['rgba(70,50,30,0.35)', '#9b7a52', '#a8875c'], grit: ['rgba(80,58,35,0.35)', 'rgba(200,170,120,0.3)'], kinds: ['tr_tree', 'tr_tree', 'tr_trees', 'tr_bushes', 'tr_rocks'], tint: null, tint3d: null, mut: 'swarm', mutText: 'SWARM: 15% MORE ZOMBIES' },
  { name: 'DUST DESERT', grass: '#c9a96e', edge: '#b39258', patch: ['rgba(150,110,60,0.12)', 'rgba(240,215,160,0.12)'], blade: ['rgba(140,110,60,0.25)', 'rgba(230,205,150,0.25)'], road: ['rgba(90,60,30,0.35)', '#8f6a44', '#9c7650'], grit: ['rgba(110,80,45,0.35)', 'rgba(240,220,170,0.35)'], kinds: ['x_cactus', 'x_cactus', 'x_bones', 'tr_rocks', 'tr_rocks', 'tr_bushes'], tint: ['rgba(200,160,70,0.42)'], tint3d: ['#c9a560', 0.5], floor: '#c2ab82', walls: [null, null, ['#c49a5e', '#7c5a34', '#dcb878', '#efd29a'], ['#b0834c', '#6a4828', '#cda668', '#e6c489']], hq: 'rgba(222,176,98,0.34)', mut: 'sand', mutText: 'SAND RUNNERS: MANY MORE FAST ZOMBIES' },
  { name: 'FROZEN NORTH', grass: '#cdd8e0', edge: '#bcc8d1', patch: ['rgba(170,195,215,0.18)', 'rgba(255,255,255,0.22)'], blade: ['rgba(150,170,190,0.25)', 'rgba(255,255,255,0.35)'], road: ['rgba(70,70,80,0.30)', '#8c8580', '#9a938d'], grit: ['rgba(90,90,100,0.30)', 'rgba(255,255,255,0.45)'], kinds: ['x_pine', 'x_pine', 'x_pine', 'x_ice', 'tr_rocks'], tint: ['rgba(235,245,255,0.5)'], tint3d: ['#eef6ff', 0.55], floor: '#aebccb', walls: [null, null, ['#8fa6ba', '#54687c', '#f4f9fd', '#ffffff'], ['#7690a8', '#43566a', '#eaf3fa', '#ffffff']], hq: 'rgba(226,240,252,0.42)', snow: true, mut: 'frost', mutText: 'FROST-HARDENED: ZOMBIES +20% HEALTH' },
  { name: 'DEAD WASTELAND', grass: '#6e6050', edge: '#5e5244', patch: ['rgba(60,40,70,0.14)', 'rgba(150,130,100,0.10)'], blade: ['rgba(50,40,35,0.35)', 'rgba(140,120,90,0.25)'], road: ['rgba(40,30,25,0.40)', '#4f4238', '#5c4e42'], grit: ['rgba(30,25,20,0.40)', 'rgba(130,110,90,0.30)'], kinds: ['x_dead', 'x_dead', 'x_wreck', 'tr_rocks', 'x_bones'], tint: ['rgba(60,45,35,0.55)'], tint3d: ['#5a4a3a', 0.6], floor: '#7c7168', walls: [null, null, ['#8a5a3c', '#4c2f20', '#a8714c', '#c08a62'], ['#74482f', '#3c2418', '#925e3e', '#ad7850']], hq: 'rgba(120,62,34,0.34)', mut: 'toxic', mutText: 'TOXIC: MORE EXPLODERS & SPITTERS, PURPLE SPREADS FASTER' },
];
const mapNo = () => g ? g.map == null ? ((g.region || 1) - 1) % 4 : g.map : 0;
const theme = () => THEMES[mapNo()];
const rk = () => Math.max(0, ((g && g.region) || 1) - 1);                 // how many regions you have cleared
const mut = () => rk() || mapNo() ? theme().mut : null;                   // this map's zombie twist (none in the valley the first time)
// ---------- veteran perks: on reaching a new region you pick 1 of 3, and they stack for the rest of the run ----------
const PERKS = [
  { id: 'cash', ic: '💰', name: 'Supply Drop', txt: 'Start with lots more coins' },
  { id: 'fire', ic: '🔥', name: 'Firepower', txt: 'All your guns, towers and soldiers +15% damage' },
  { id: 'walls', ic: '🧱', name: 'Thick Walls', txt: 'All walls and gates +25% health' },
  { id: 'hero', ic: '🦸', name: 'Hero Training', txt: 'Your hero +40% damage, +50% health' },
  { id: 'bounty', ic: '🪙', name: 'Bounty', txt: 'Zombies drop +30% coins' },
  { id: 'hq', ic: '🏰', name: 'Fortified HQ', txt: 'HQ +300 max health' },
  { id: 'motor', ic: '🚙', name: 'Heavy Vehicles', txt: 'Patrol car +40% armour, gunship +40% fuel' },
];
const perk = id => (g && g.perks && g.perks[id]) || 0;
function perkBoxes() { return [0, 1, 2].map(i => ({ x: 40, y: 250 + i * 190, w: W - 80, h: 160 })); }
function offerPerks() { const p = shuffle(PERKS.slice()); g.perkOffer = p.slice(0, 3).map(q => q.id); state = 'perk'; $('pauseBtn').style.display = 'none'; }
function applyPerk(id) {
  g.perks[id] = (g.perks[id] || 0) + 1;   // saved into save.perks when you travel on
  if (id === 'cash') g.coins += 250 + 150 * g.region;
  if (id === 'hq') { g.hq.max += 300; g.hq.hp = g.hq.max; }
  if (id === 'hero') { g.hero.max = Math.round(100 * (1 + 0.5 * perk('hero'))); g.hero.hp = g.hero.max; }
  if (id === 'walls') refreshNet();
  const P = PERKS.find(q => q.id === id); g.banner = { text: P.ic + ' ' + P.name.toUpperCase(), t: 0, col: '#7dff6a', sub: theme().mutText };
  g.perkOffer = null; state = 'play'; $('pauseBtn').style.display = 'block'; sfx('build');
}
function perkTap(p) { const i = perkBoxes().findIndex(b => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h); if (i >= 0 && g.perkOffer) applyPerk(g.perkOffer[i]); }
function drawPerks() {
  ctx.save(); ctx.fillStyle = theme().edge; ctx.fillRect(0, 0, W, H); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd24a'; ctx.font = '900 30px system-ui'; ctx.fillText('REGION ' + g.region + ': ' + theme().name, W / 2, 90);
  ctx.fillStyle = '#ff8a6a'; ctx.font = '800 15px system-ui'; ctx.fillText('⚠ ' + theme().mutText, W / 2, 132);
  ctx.fillStyle = '#fff'; ctx.font = '800 20px system-ui'; ctx.fillText('Pick a veteran perk (they stack)', W / 2, 200);
  perkBoxes().forEach((b, i) => {
    const P = PERKS.find(q => q.id === g.perkOffer[i]), n = perk(P.id), pulse = 0.5 + 0.5 * Math.sin(g.time * 4 + i);
    ctx.fillStyle = '#2a2f38'; rr(ctx, b.x, b.y, b.w, b.h, 18); ctx.fill(); ctx.strokeStyle = 'rgba(255,210,74,' + (0.5 + 0.4 * pulse) + ')'; ctx.lineWidth = 4; ctx.stroke();
    ctx.font = '54px system-ui'; ctx.fillText(P.ic, b.x + 60, b.y + b.h / 2);
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 24px system-ui'; ctx.fillText(P.name + (n ? '  ×' + (n + 1) : ''), b.x + 112, b.y + 52);
    ctx.fillStyle = '#ddd'; ctx.font = '700 16px system-ui'; wrapText(P.txt, b.x + 112, b.y + 92, b.w - 130, 22); ctx.textAlign = 'center';
  });
  const k = rk(), y0 = 250 + 3 * 190 + 10;
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; rr(ctx, 40, y0, W - 80, 150, 16); ctx.fill();
  ctx.fillStyle = '#ff8a6a'; ctx.font = '900 18px system-ui'; ctx.fillText('ZOMBIES HERE', W / 2, y0 + 26);
  ctx.fillStyle = '#eee'; ctx.font = '700 15px system-ui';
  ['+' + Math.round(30 * k) + '% health · +' + Math.round(20 * k) + '% more per wave · +' + 5 * k + '% speed', 'Brutes, wreckers and spitters turn up ' + 2 * k + ' waves sooner', 'You keep: shelter floors' + (Object.keys(g.perks).length ? ', your perks' : '') + ' · start with ' + Math.floor(g.coins) + ' coins'].forEach((t, i) => ctx.fillText(t, W / 2, y0 + 60 + i * 28));
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function wrapText(t, x, y, mw, lh) { let line = ''; for (const w of t.split(' ')) { const tt = line ? line + ' ' + w : w; if (ctx.measureText(tt).width > mw && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = tt; } ctx.fillText(line, x, y); }
const GRASS = THEMES.map(t => t.grass);
// home base sites move to a new spot each region
const SITE_SPOTS = { west: [[-750, 1900], [-120, 2910], [-520, 1560], [-170, 2060]], east: [[2550, 1900], [1890, 2960], [2340, 1560], [1990, 2060]], north: [[250, 50], [1400, -140], [-350, 10], [2000, -240]] };
const BARRELS = [];
// ---------- four maps: each has its own roads, its own main base (size, gates, where things stand) and its own places for more bases ----------
// roads: [from, to, points between, comes and goes?]. gN, gW and gE are the base's gates
const MAP0 = { nodes: Object.assign({}, NODES), edges: EDGES.slice() };
const LAYOUTS = [
  { base: 'THE LAST GATE', x0: 600, x1: 1200, y1: 2240, gN: 900, gW: 1950, gE: 1950 },
  { base: 'FORT DUNE', x0: 470, x1: 1330, y1: 2200, gN: 760, gW: 2040, gE: 1860,
    at: { t1: [640, 1880], kennel: [620, 2130], sl2: [1160, 2000], sn1: [560, 1775], t2: [1090, 1850] },
    areas: { west: 'WEST DUNES', east: 'RED MESA', north: 'SUN CANYON', far: 'FAR SANDS' }, sites: { west: [-120, 2910], east: [1890, 2960], north: [1400, -140] },
    nodes: { eN: [1500, MY0 - 60], eNW: [MX0 - 60, -300], eNE: [MX1 + 60, -700], eW: [MX0 - 60, 1500], eE: [MX1 + 60, 1700], eSW: [MX0 - 60, 2350], eSE: [MX1 + 60, 2300], P: [-300, 500], Q: [2200, 500], R: [760, 700], S: [760, 1250], WW: [-200, 1700], EE: [2000, 1500], SW: [-100, 2400], SE: [2000, 2350] },
    edges: [['eN', 'Q', [[2100, -900], [2200, -200]]], ['eN', 'R', [[900, -1200], [760, -400]], 1], ['eNW', 'P', [[-900, 100]]], ['eNE', 'Q', [[2900, 100]]], ['P', 'R', [[250, 640]]], ['Q', 'R', [[1500, 640]]], ['P', 'WW', [[-350, 1100]], 1], ['Q', 'EE', [[2250, 1000]], 1],
      ['R', 'S', []], ['S', 'gN', []], ['R', 'WW', [[300, 1000]], 1], ['R', 'EE', [[1400, 1000]], 1], ['WW', 'S', [[300, 1450]], 1], ['EE', 'S', [[1300, 1300]], 1], ['eW', 'WW', [[-1000, 1600]]], ['eE', 'EE', [[2800, 1650]]], ['WW', 'gW', [[-50, 2040]]], ['EE', 'gE', [[1800, 1860]]],
      ['eSW', 'SW', [[-1000, 2400]]], ['SW', 'gW', [[150, 2130]]], ['eSE', 'SE', [[2900, 2400]]], ['SE', 'gE', [[1650, 2000]]], ['eNW', 'WW', [[-900, 100], [-900, 1100]], 1], ['eNE', 'EE', [[2900, 100], [2800, 1000]], 1]] },
  { base: 'ICE CITADEL', x0: 580, x1: 1220, y1: 2340, gN: 1060, gW: 1850, gE: 2150,
    at: { t1: [800, 1900], t2: [930, 1850], sn1: [650, 1965], sn2: [1165, 1905], sl1: [650, 2075], sl2: [1165, 2020], table: [1030, 2130] },
    areas: { west: 'ICE FIELDS', east: 'GLACIER RIDGE', north: 'SNOW WOODS', far: 'FAR NORTH' }, sites: { west: [-520, 1560], east: [2340, 1560], north: [-350, 10] },
    nodes: { eN: [300, MY0 - 60], eNW: [MX0 - 60, 900], eNE: [MX1 + 60, -200], eW: [MX0 - 60, 2000], eE: [MX1 + 60, 2200], eSW: [MX0 - 60, 2900], eSE: [MX1 + 60, 3000], A: [400, 200], B: [1700, 300], J: [1060, 900], M: [1060, 1350], WW: [80, 1350], EE: [1800, 1750], SW: [-100, 2200], SE: [1900, 2500] },
    edges: [['eN', 'A', [[450, -1200], [200, -500]]], ['eN', 'B', [[450, -1200], [1300, -700], [1500, -150]], 1], ['eNW', 'WW', [[-1100, 1000], [-500, 900], [-150, 1050]]], ['eNE', 'B', [[2800, -100], [2300, 400]]], ['A', 'J', [[500, 600], [850, 700]]], ['B', 'J', [[1600, 700], [1300, 780]]], ['J', 'M', []], ['M', 'gN', []],
      ['A', 'WW', [[150, 600], [-50, 950]], 1], ['B', 'EE', [[1850, 900], [1650, 1300]], 1], ['WW', 'M', [[450, 1250], [750, 1280]], 1], ['EE', 'M', [[1500, 1500]], 1], ['eNE', 'EE', [[2800, -100], [2850, 900], [1900, 1150]], 1], ['WW', 'gW', [[150, 1650], [350, 1850]]], ['EE', 'gE', [[1750, 2000], [1500, 2150]]],
      ['eW', 'SW', [[-1100, 2050], [-600, 2250]]], ['SW', 'gW', [[250, 2050], [380, 1880]]], ['eSW', 'SW', [[-900, 2800], [-350, 2550]]], ['eE', 'SE', [[2900, 2150], [2400, 2350]]], ['SE', 'gE', [[1600, 2300]]], ['eSE', 'SE', [[2700, 2900], [2200, 2650]]]] },
  { base: 'IRON RUINS', x0: 520, x1: 1280, y1: 2280, gN: 900, gW: 1800, gE: 1800,
    at: { sn1: [620, 1935], sn2: [1180, 1935], sl1: [620, 2050], sl2: [1180, 2050] },
    areas: { west: 'ASH FIELDS', east: 'BURNT RIDGE', north: 'DEAD WOODS', far: 'GROUND ZERO' }, sites: { west: [-170, 2060], east: [1990, 2060], north: [2000, -240] },
    nodes: { eN: [900, MY0 - 60], eNW: [MX0 - 60, -900], eNE: [MX1 + 60, 700], eW: [MX0 - 60, 700], eE: [MX1 + 60, 1500], eSW: [MX0 - 60, 3000], eSE: [MX1 + 60, 2900], X: [900, -200], L: [0, 500], R: [1900, 700], H: [900, 700], M: [900, 1300], WW: [-100, 1500], EE: [1950, 1450], SW: [-50, 2600], SE: [1900, 2600] },
    edges: [['eN', 'X', []], ['X', 'H', []], ['X', 'L', [[500, 0]], 1], ['X', 'R', [[1300, 200]], 1], ['H', 'M', []], ['M', 'gN', []], ['eNW', 'L', [[-900, -300], [-400, 100]]], ['eNE', 'R', [[2800, 500]]], ['L', 'H', [[450, 500]]], ['R', 'H', [[1400, 750]]], ['L', 'WW', [[-200, 1000]], 1], ['R', 'EE', [[2150, 1100]], 1],
      ['WW', 'M', [[450, 1250]], 1], ['EE', 'M', [[1350, 1250]], 1], ['eW', 'WW', [[-1000, 1100]]], ['eE', 'EE', [[2700, 1500]]], ['WW', 'gW', [[200, 1700]]], ['EE', 'gE', [[1600, 1700]]], ['eSW', 'SW', [[-900, 2800]]], ['SW', 'gW', [[300, 2300], [330, 1950]]], ['eSE', 'SE', [[2700, 2800]]], ['SE', 'gE', [[1520, 2300], [1480, 1950]]]] },
];
for (const L of LAYOUTS) { const n = L.nodes; if (!n) { L.nodes = MAP0.nodes; L.roads = MAP0.edges; continue; } n.gN = [L.gN, 1636]; n.gW = [L.x0 - 44, L.gW]; n.gE = [L.x1 + 44, L.gE]; L.roads = L.edges.map(([a, b, via, opt], i) => ({ i, a, b, opt: !!opt, pts: [n[a], ...via, n[b]] })); }
// every position in the main base is written for the first map; mp moves it into this map's base
let LAY = 0, BASE_Y1 = 2240;
const mp = (x, y) => { const L = LAYOUTS[LAY]; return LAY ? [Math.round(L.x0 + (x - 600) / 600 * (L.x1 - L.x0)), Math.round(y <= 2240 ? 1680 + (y - 1680) * (L.y1 - 1680) / 560 : L.y1 + y - 2240)] : [x, y]; };
const mpo = (x, y) => { const q = mp(x, y); return { x: q[0], y: q[1] }; };
const HOME0 = { steps: STEPS.filter(q => q.kind !== 'wall').map(q => [q, q.x, q.y]), posts: POSTS.map(q => q.slice()), spots: null };
function applyMap(i) {
  const L = LAYOUTS[i] || LAYOUTS[0]; LAY = LAYOUTS.indexOf(L); BASE_Y1 = L.y1; EXP_Y1 = L.y1 + 280;
  for (const k in NODES) delete NODES[k]; Object.assign(NODES, L.nodes); EDGES.length = 0; EDGES.push(...L.roads);
  C.x0 = L.x0; C.x1 = L.x1; C.y0 = 1680; C.y1 = L.y1;
  const N = L.gN, Wy = L.gW, Ey = L.gE, set = (q, o) => Object.assign(q, o);
  set(GATES.N, { x: N - 50, out: [N, 1646], inn: [N, 1770], pad: [N, 1790] });
  set(GATES.W, { x: L.x0, y: Wy - 50, out: [L.x0 - 34, Wy], inn: [L.x0 + 90, Wy], pad: [L.x0 + 90, Wy] });
  set(GATES.E, { x: L.x1 - 30, y: Ey - 50, out: [L.x1 + 34, Ey], inn: [L.x1 - 90, Ey], pad: [L.x1 - 90, Ey] });
  const a = (N - 50 - L.x0) / 2, b = (L.x1 - N - 50) / 2, B = L.y1 - 30, h = (L.x1 - L.x0) / 2;
  set(SEC.wTL1, { x: L.x0, w: a }); set(SEC.wTL2, { x: L.x0 + a, w: a }); set(SEC.wTR1, { x: N + 50, w: b }); set(SEC.wTR2, { x: N + 50 + b, w: b });
  set(SEC.wL1, { x: L.x0, h: Wy - 50 - 1710 }); set(SEC.wL2, { x: L.x0, y: Wy + 50, h: B - Wy - 50 }); set(SEC.wR1, { x: L.x1 - 30, h: Ey - 50 - 1710 }); set(SEC.wR2, { x: L.x1 - 30, y: Ey + 50, h: B - Ey - 50 });
  set(SEC.wB1, { x: L.x0, y: B, w: h }); set(SEC.wB2, { x: L.x0 + h, y: B, w: h }); set(SEC.wL3, { x: L.x0, y: B }); set(SEC.wR3, { x: L.x1 - 30, y: B });
  const put = (q, x, y) => { q.x = Math.round(x); q.y = Math.round(y); }, P = (q, x, y) => put(q, ...mp(x, y));
  P(HQ, 900, 2090); P(TABLE_POS, 1030, 2000); P(BARRACKS2, 900, 2400); if (L.at && L.at.table) put(TABLE_POS, L.at.table[0], L.at.table[1] - 55);
  const over = { t3: [L.x0 - 80, 1600], t4: [L.x1 + 80, 1600], t5: [N - 180, 1530], t6: [N + 180, 1530], egate: [N, 1790], gateN: GATES.N.pad, gateW: GATES.W.pad, gateE: GATES.E.pad };
  for (const [q, x, y] of HOME0.steps) { const o = (L.at || {})[q.id] || (LAY ? over[q.id] : null); if (o) put(q, o[0], o[1]); else P(q, x, y); }
  HOME0.posts.forEach(([x, y], k) => { const q = mp(x, y); if (LAY && y < 1880 && x > 840 && x < 960) q[0] = N + (x - 900); POSTS[k][0] = q[0]; POSTS[k][1] = q[1]; });
  BARRELS.splice(0, 9, [L.x0 + 18, 1726], [L.x1 - 18, 1726], [L.x0 + 18, L.y1 + 20], [L.x1 - 18, L.y1 + 20], [N - 72, 1730], [N + 72, 1730]);
  for (const q of SITES) { const o = (L.sites || {})[q.area.id] || SITE_SPOTS[q.area.id][0]; q.x = q.area.site.x = o[0]; q.y = q.area.site.y = o[1]; }
  for (const q of AREAS) { q.n0 = q.n0 || q.name; q.name = (L.areas || {})[q.id] || q.n0; }
  // gun platforms along the roads: hand-placed on the first map, found beside the roads on the others
  if (!HOME0.spots) HOME0.spots = SPOTS.map(q => [q.x, q.y]);
  if (!LAY) SPOTS.forEach((q, k) => put(q, ...HOME0.spots[k]));
  else if (L.spots) SPOTS.forEach((q, k) => put(q, ...L.spots[k]));
  else { const R = rng(900 + LAY), got = []; for (let t = 0; t < 9000 && got.length < SPOTS.length; t++) {
      const e = EDGES[Math.floor(R() * EDGES.length)], c = pathPoints(e.pts, 40), w = c[Math.floor(R() * c.length)]; if (!w) continue; const sd = R() < 0.5 ? 1 : -1, x = w.x - Math.sin(w.a) * 104 * sd, y = w.y + Math.cos(w.a) * 104 * sd, near = 420 + got.length * 75;
      if (gapTo({ x0: C.x0, x1: C.x1, y0: C.y0, y1: EXP_Y1 }, x, y) < 95 || gapTo({ x0: C.x0, x1: C.x1, y0: C.y0, y1: EXP_Y1 }, x, y) > near || distToPath(x, y, true) < 88 || got.some(q => Math.hypot(q[0] - x, q[1] - y) < 190) || STEPS.some(q => q.kind === 'tower' && Math.hypot(q.x - x, q.y - y) < 130) || SITES.some(q => Math.abs(q.x - x) < BASE_W / 2 + 80 && Math.abs(q.y - y) < BASE_H / 2 + 80)) continue; got.push([Math.round(x), Math.round(y)]); }
    while (got.length < SPOTS.length) got.push([MX0 + 80, MY0 + 80 + got.length * 120]); L.spots = got; SPOTS.forEach((q, k) => put(q, ...got[k])); }
  placeSections();
}
// trees and rocks recoloured for the region (snowy, dusty, dead), made once per picture
function themeArt(k) {
  if (XART[k]) { if (!ART[k]) xArt(k); return k; }
  const t = theme(); if (!t.tint) return k;
  const key = k + '@' + t.name, a = ART[k];
  if (ART[key]) return key; if (!a || !a.img || !(a.img.width || a.img.naturalWidth)) return k;
  const c = document.createElement('canvas'); c.width = a.img.width || a.img.naturalWidth; c.height = a.img.height || a.img.naturalHeight;
  const x = c.getContext('2d'); x.drawImage(a.img, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = t.tint[0]; x.fillRect(0, 0, c.width, c.height);
  ART[key] = Object.assign({}, a, { img: c }); return key;
}
// buildings take on the colour of the place: sandy, frosted or rusty. Made once per picture
const LOOK = new Set(['hq_body', 'barracks_body', 'twbase_body', 'wtower_body', 'wtower_front', 'snest_body', 'snest_front', 'pillbox_body', 'kennel_body', 'spost_body']), LOOKS = {};
function vehLook(k) {
  const im = VEHS[k], t = g && LOOK.has(k) ? theme().hq : null; if (!im || !t) return im; const key = k + mapNo(); if (LOOKS[key]) return LOOKS[key];
  const c = document.createElement('canvas'); c.width = im.width || im.naturalWidth; c.height = im.height || im.naturalHeight; if (!c.width) return im;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-atop'; x.fillStyle = t; x.fillRect(0, 0, c.width, c.height); return LOOKS[key] = c;
}
// plants and wrecks that only grow or lie on one of the maps
const XART = {
  x_cactus(x) { x.lineCap = 'round'; x.strokeStyle = '#2f5a2c'; x.lineWidth = 34; x.beginPath(); x.moveTo(128, 236); x.lineTo(128, 120); x.stroke(); x.lineWidth = 22; x.beginPath(); x.moveTo(128, 186); x.lineTo(84, 186); x.lineTo(84, 148); x.moveTo(128, 170); x.lineTo(172, 170); x.lineTo(172, 126); x.stroke(); x.strokeStyle = '#4f8a42'; x.lineWidth = 22; x.beginPath(); x.moveTo(125, 234); x.lineTo(125, 122); x.stroke(); x.lineWidth = 12; x.beginPath(); x.moveTo(125, 184); x.lineTo(83, 184); x.lineTo(83, 149); x.moveTo(130, 168); x.lineTo(170, 168); x.lineTo(170, 127); x.stroke(); x.fillStyle = '#e8f0c0'; for (let i = 0; i < 8; i++) x.fillRect(118 + i % 2 * 12, 126 + i * 13, 3, 5); x.fillStyle = '#e8618a'; x.beginPath(); x.arc(126, 104, 7, 0, 7); x.arc(170, 114, 5, 0, 7); x.fill(); },
  x_bones(x) { x.strokeStyle = '#8f8672'; x.lineCap = 'round'; x.lineWidth = 9; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(112 + i * 20, 236, 34 - i * 3, 3.5, 5.3); x.stroke(); } x.strokeStyle = '#ece3cc'; x.lineWidth = 6; for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(111 + i * 20, 234, 34 - i * 3, 3.5, 5.3); x.stroke(); } x.fillStyle = '#ece3cc'; x.strokeStyle = '#8f8672'; x.lineWidth = 3; x.beginPath(); x.ellipse(74, 228, 21, 15, 0, 0, 7); x.fill(); x.stroke(); x.fillStyle = '#3a332a'; x.beginPath(); x.arc(66, 226, 5, 0, 7); x.arc(81, 226, 5, 0, 7); x.fill(); },
  x_pine(x) { x.fillStyle = '#5a4030'; x.fillRect(120, 206, 16, 38); for (const [y, w, c] of [[222, 62, '#2c5148'], [188, 52, '#33604f'], [156, 40, '#3b6c58'], [126, 27, '#447a62']]) { x.fillStyle = c; x.beginPath(); x.moveTo(128, y - 58); x.lineTo(128 + w, y); x.quadraticCurveTo(128, y + 14, 128 - w, y); x.fill(); x.fillStyle = '#f6fbff'; x.beginPath(); x.moveTo(128, y - 58); x.lineTo(128 + w * 0.62, y - 21); x.quadraticCurveTo(128 + w * 0.3, y - 30, 128 + w * 0.12, y - 14); x.quadraticCurveTo(128 - w * 0.2, y - 30, 128 - w * 0.62, y - 21); x.fill(); } },
  x_ice(x) { for (const [a, h, w, c, l] of [[96, 70, 20, '#8fc0e0', '#d6efff'], [132, 112, 26, '#9fd0ee', '#eefaff'], [166, 58, 18, '#86b6d8', '#cdeaff']]) { x.fillStyle = c; x.beginPath(); x.moveTo(a - w, 242); x.lineTo(a - w * 0.5, 242 - h * 0.8); x.lineTo(a, 242 - h); x.lineTo(a + w, 242 - h * 0.45); x.lineTo(a + w, 242); x.fill(); x.fillStyle = l; x.beginPath(); x.moveTo(a - w * 0.6, 240); x.lineTo(a - w * 0.4, 242 - h * 0.75); x.lineTo(a, 242 - h); x.lineTo(a, 240); x.fill(); } },
  x_dead(x) { const br = (a, b, c, d, w) => { x.lineWidth = w; x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); }; x.lineCap = 'round'; for (const [col, o, k] of [['#241b16', 0, 1], ['#4f3d31', -3, 0.55]]) { x.strokeStyle = col; br(128 + o, 244, 124 + o, 170, 20 * k); br(124 + o, 176, 92 + o, 124, 12 * k); br(92 + o, 124, 72 + o, 112, 7 * k); br(92 + o, 124, 98 + o, 92, 7 * k); br(124 + o, 170, 152 + o, 116, 13 * k); br(152 + o, 116, 184 + o, 102, 7 * k); br(152 + o, 116, 148 + o, 78, 8 * k); br(148 + o, 80, 164 + o, 62, 5 * k); } },
  x_wreck(x) { x.fillStyle = 'rgba(0,0,0,0.3)'; x.beginPath(); x.ellipse(130, 238, 74, 14, 0, 0, 7); x.fill(); x.fillStyle = '#5c3220'; x.beginPath(); x.moveTo(60, 232); x.lineTo(64, 200); x.lineTo(92, 194); x.lineTo(108, 168); x.lineTo(160, 168); x.lineTo(178, 196); x.lineTo(200, 202); x.lineTo(202, 232); x.fill(); x.fillStyle = '#8a4c2e'; x.fillRect(66, 200, 130, 11); x.fillStyle = '#17130f'; x.beginPath(); x.moveTo(100, 194); x.lineTo(112, 174); x.lineTo(130, 174); x.lineTo(130, 194); x.moveTo(136, 194); x.lineTo(136, 174); x.lineTo(156, 174); x.lineTo(168, 194); x.fill(); for (const a of [90, 172]) { x.fillStyle = '#15110e'; x.beginPath(); x.arc(a, 232, 14, 0, 7); x.fill(); x.fillStyle = '#4a4038'; x.beginPath(); x.arc(a, 232, 6, 0, 7); x.fill(); } },
};
function xArt(k) { const c = document.createElement('canvas'); c.width = c.height = 256; XART[k](c.getContext('2d')); ART[k] = { origin: [128, 246], anims: {}, img: c }; }
// big features painted into the ground, kept off the roads and the bases
function drawLand(b, R) {
  const m = mapNo(), spot = r => { for (let i = 0; i < 60; i++) { const x = MX0 + 150 + R() * (MX1 - MX0 - 300), y = MY0 + 150 + R() * (MY1 - MY0 - 300); if (distToPath(x, y, true) > r + 90 && gapTo({ x0: C.x0, x1: C.x1, y0: C.y0, y1: EXP_Y1 }, x, y) > r + 90 && !SITES.some(q => Math.abs(q.x - x) < BASE_W / 2 + r + 40 && Math.abs(q.y - y) < BASE_H / 2 + r + 40)) return [x, y]; } return null; };
  const blob = (x, y, r, k = 0.62, n = 9) => { const ph = R() * 6, q = []; for (let i = 0; i < n; i++) { const a = i / n * 6.283, e = r * (0.82 + 0.18 * Math.sin(a * 3 + ph) + 0.08 * R()); q.push([x + Math.cos(a) * e, y + Math.sin(a) * e * k]); } b.beginPath(); for (let i = 0; i <= n; i++) { const p0 = q[i % n], p1 = q[(i + 1) % n], mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2; i ? b.quadraticCurveTo(p0[0], p0[1], mx, my) : b.moveTo(mx, my); } b.closePath(); };
  if (m === 0) {
    for (let i = 0; i < 7; i++) { const r = 130 + R() * 70, p = spot(r); if (!p) continue; const [x, y] = p, w = r * 1.5, h = r * 0.95; b.save(); b.translate(x, y); b.rotate((R() - 0.5) * 0.5); b.fillStyle = '#7a5c36'; b.fillRect(-w / 2, -h / 2, w, h); const wheat = i % 2; for (let j = -h / 2 + 8; j < h / 2 - 4; j += 15) { b.fillStyle = '#5f4526'; b.fillRect(-w / 2, j + 7, w, 4); b.fillStyle = wheat ? '#d6b04a' : '#6fa03e'; for (let k = -w / 2 + 6; k < w / 2 - 4; k += 9) { b.beginPath(); b.ellipse(k, j, 4, 6, 0, 0, 6.283); b.fill(); } } b.strokeStyle = '#8a6a3e'; b.lineWidth = 4; b.strokeRect(-w / 2, -h / 2, w, h); b.restore(); }
    for (let i = 0; i < 900; i++) { b.fillStyle = ['#ffffff', '#ffe14d', '#e77aa8', '#8fb4ff'][i % 4]; const x = MX0 + R() * (MX1 - MX0), y = MY0 + R() * (MY1 - MY0); b.beginPath(); b.arc(x, y, 2.4, 0, 6.283); b.arc(x + 5, y + 3, 2, 0, 6.283); b.fill(); }
  } else if (m === 1) {
    for (let i = 0; i < 70; i++) { const x = MX0 + R() * (MX1 - MX0), y = MY0 + R() * (MY1 - MY0), w = 140 + R() * 240; b.fillStyle = 'rgba(120,84,40,0.20)'; b.beginPath(); b.moveTo(x - w, y); b.quadraticCurveTo(x, y - w * 0.3, x + w, y); b.quadraticCurveTo(x + w * 0.2, y + w * 0.06, x - w, y); b.fill(); b.strokeStyle = 'rgba(255,238,196,0.5)'; b.lineWidth = 5; b.beginPath(); b.moveTo(x - w, y); b.quadraticCurveTo(x, y - w * 0.3, x + w, y); b.stroke(); }
    for (let i = 0; i < 6; i++) { const r = 150 + R() * 120, p = spot(r); if (!p) continue; b.fillStyle = '#b38a58'; blob(p[0], p[1], r); b.fill(); b.save(); b.clip(); b.strokeStyle = 'rgba(92,62,34,0.6)'; b.lineWidth = 3; for (let j = 0; j < 46; j++) { let x = p[0] + (R() - 0.5) * r * 2, y = p[1] + (R() - 0.5) * r * 1.3; b.beginPath(); b.moveTo(x, y); for (let k = 0; k < 3; k++) { x += (R() - 0.5) * 70; y += (R() - 0.5) * 50; b.lineTo(x, y); } b.stroke(); } b.restore(); }
  } else if (m === 2) {
    for (let i = 0; i < 9; i++) { const r = 140 + R() * 140, p = spot(r); if (!p) continue; b.fillStyle = '#eef5fa'; blob(p[0], p[1] + 4, r + 14); b.fill(); b.fillStyle = '#9cc8e2'; blob(p[0], p[1], r); b.fill(); b.save(); b.clip(); b.fillStyle = 'rgba(255,255,255,0.28)'; b.beginPath(); b.ellipse(p[0] - r * 0.3, p[1] - r * 0.2, r * 0.6, r * 0.22, -0.3, 0, 6.283); b.fill(); b.strokeStyle = 'rgba(255,255,255,0.75)'; b.lineWidth = 2.5; for (let j = 0; j < 12; j++) { let x = p[0] + (R() - 0.5) * r * 1.6, y = p[1] + (R() - 0.5) * r; b.beginPath(); b.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (R() - 0.5) * 90; y += (R() - 0.5) * 60; b.lineTo(x, y); } b.stroke(); } b.restore(); }
    for (let i = 0; i < 150; i++) { const x = MX0 + R() * (MX1 - MX0), y = MY0 + R() * (MY1 - MY0), w = 40 + R() * 90; b.fillStyle = 'rgba(140,165,190,0.35)'; b.beginPath(); b.ellipse(x, y + 7, w, w * 0.25, 0, 0, 6.283); b.fill(); b.fillStyle = 'rgba(255,255,255,0.85)'; b.beginPath(); b.ellipse(x, y, w, w * 0.25, 0, 0, 6.283); b.fill(); }
  } else {
    for (let i = 0; i < 34; i++) { const r = 45 + R() * 75, p = spot(r); if (!p) continue; b.fillStyle = '#8a7a66'; blob(p[0], p[1] - 3, r + 12); b.fill(); b.fillStyle = '#3a2f27'; blob(p[0], p[1], r); b.fill(); b.fillStyle = '#241c17'; blob(p[0], p[1] + r * 0.1, r * 0.7); b.fill(); }
    for (let i = 0; i < 9; i++) { const r = 90 + R() * 110, p = spot(r); if (!p) continue; b.fillStyle = '#2d3a16'; blob(p[0], p[1], r + 12); b.fill(); b.fillStyle = '#86b82a'; blob(p[0], p[1], r); b.fill(); b.save(); b.clip(); b.fillStyle = 'rgba(210,255,90,0.55)'; for (let j = 0; j < 14; j++) { b.beginPath(); b.ellipse(p[0] + (R() - 0.5) * r * 1.7, p[1] + (R() - 0.5) * r, 5 + R() * 15, 3 + R() * 8, 0, 0, 6.283); b.fill(); } b.restore(); }
    for (let i = 0; i < 60; i++) { let x = MX0 + R() * (MX1 - MX0), y = MY0 + R() * (MY1 - MY0); b.strokeStyle = 'rgba(25,18,14,0.6)'; b.lineWidth = 4 + R() * 4; b.beginPath(); b.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (R() - 0.5) * 140; y += (R() - 0.4) * 80; b.lineTo(x, y); } b.stroke(); }
  }
}
function buildBackground() {
  bg = document.createElement('canvas'); bg.width = Math.ceil((MX1 - MX0) * BGS); bg.height = Math.ceil((MY1 - MY0) * BGS);
  const b = bg.getContext('2d'), R = rng(77 + 131 * mapNo()); b.scale(BGS, BGS); b.translate(-MX0, -MY0);
  const BW = MX1 - MX0, BH = MY1 - MY0, rx = () => MX0 + R() * BW, ry = () => MY0 + R() * BH;
  const TH = theme(); b.fillStyle = TH.grass; b.fillRect(MX0, MY0, BW, BH);
  for (let i = 0; i < 9000; i++) {                          // soft grass patches
    const x = rx(), y = ry(), r = 20 + R() * 70;
    b.fillStyle = TH.patch[R() < 0.5 ? 0 : 1];
    b.beginPath(); b.ellipse(x, y, r, r * 0.6, 0, 0, 6.283); b.fill();
  }
  for (let i = 0; i < 26000; i++) {                         // grass blades
    const x = rx(), y = ry();
    b.strokeStyle = TH.blade[R() < 0.5 ? 0 : 1]; b.lineWidth = 1.5;
    b.beginPath(); b.moveTo(x, y); b.lineTo(x + R() * 4 - 2, y - 4 - R() * 5); b.stroke();
  }
  drawLand(b, R);
  // the road the horde walks down
  const road = (w, col) => { for (const e of EDGES) { if (!edgeOn(e)) continue; b.strokeStyle = col; b.lineWidth = w; b.lineJoin = 'round'; b.lineCap = 'round'; b.beginPath(); e.pts.forEach(([x, y], i) => i ? b.lineTo(x, y) : b.moveTo(x, y)); if (GATE_NODE[e.b]) { const G = GATES[GATE_NODE[e.b]]; b.lineTo(G.x + G.w / 2, G.y + G.h / 2); } b.stroke(); } };
  road(138, TH.road[0]); road(122, TH.road[1]); road(96, TH.road[2]);
  for (let i = 0; i < 3200; i++) { const x = rx(), y = ry(); if (distToPath(x, y) < 55) { b.fillStyle = TH.grit[R() < 0.5 ? 0 : 1]; b.fillRect(x, y, 3 + R() * 4, 2 + R() * 3); } }
  // compound floor: concrete slabs
  b.fillStyle = TH.floor || '#9aa0a6'; b.fillRect(C.x0, C.y0, C.x1 - C.x0, C.y1 - C.y0);
  for (let y = C.y0; y < C.y1; y += 50) for (let x = C.x0; x < C.x1; x += 50) {
    b.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + R() * 0.05})`; b.fillRect(x, y, 50, 50);
    b.strokeStyle = 'rgba(60,64,70,0.35)'; b.lineWidth = 1.5; b.strokeRect(x + 0.5, y + 0.5, 49, 49);
  }
  // yellow hazard lines leading in from the gate
  b.strokeStyle = 'rgba(255,204,51,0.55)'; b.lineWidth = 4; b.setLineDash([16, 12]);
  b.beginPath();
  for (const G of Object.values(GATES)) {
    if (G.fwd) continue;
    if (G.horiz) { b.moveTo(G.x + 6, G.y + 30); b.lineTo(G.x + 6, G.y + 150); b.moveTo(G.x + G.w - 6, G.y + 30); b.lineTo(G.x + G.w - 6, G.y + 150); }
    else { const dir = G.inn[0] > G.x ? 1 : -1, x0 = dir > 0 ? G.x + G.w : G.x; b.moveTo(x0, G.y + 6); b.lineTo(x0 + dir * 120, G.y + 6); b.moveTo(x0, G.y + G.h - 6); b.lineTo(x0 + dir * 120, G.y + G.h - 6); }
  }
  b.stroke(); b.setLineDash([]);
  // stone platforms for cannons and machine guns along the roads
  for (const q of SPOTS) {
    b.fillStyle = 'rgba(0,0,0,0.25)'; b.beginPath(); b.ellipse(q.x + 3, q.y + 3, 50, 25, 0, 0, 6.283); b.fill();
    b.fillStyle = '#8b8f96'; b.beginPath(); b.ellipse(q.x, q.y, 48, 24, 0, 0, 6.283); b.fill();
    b.fillStyle = '#a9adb4'; b.beginPath(); b.ellipse(q.x, q.y - 3, 44, 21, 0, 0, 6.283); b.fill();
    b.strokeStyle = 'rgba(60,60,66,0.6)'; b.lineWidth = 1.5;
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; b.beginPath(); b.moveTo(q.x + Math.cos(a) * 18, q.y - 3 + Math.sin(a) * 9); b.lineTo(q.x + Math.cos(a) * 44, q.y - 3 + Math.sin(a) * 21); b.stroke(); }
    b.strokeStyle = 'rgba(255,204,51,0.8)'; b.lineWidth = 3; b.beginPath(); b.ellipse(q.x, q.y - 3, 18, 9, 0, 0, 6.283); b.stroke();
  }
  // scorch marks and cracks: the base was overrun before you got here
  for (let i = 0; i < 22; i++) {
    const x = C.x0 + 20 + R() * (C.x1 - C.x0 - 40), y = C.y0 + 20 + R() * (C.y1 - C.y0 - 40), r = 18 + R() * 40;
    const gr = b.createRadialGradient(x, y, 2, x, y, r); gr.addColorStop(0, 'rgba(25,20,15,0.55)'); gr.addColorStop(1, 'rgba(25,20,15,0)');
    b.fillStyle = gr; b.beginPath(); b.ellipse(x, y, r, r * 0.6, 0, 0, 6.283); b.fill();
    b.strokeStyle = 'rgba(30,30,34,0.5)'; b.lineWidth = 1.5; b.beginPath(); b.moveTo(x, y); let cx = x, cy = y;
    for (let j = 0; j < 4; j++) { cx += R() * 30 - 15; cy += R() * 20 - 10; b.lineTo(cx, cy); } b.stroke();
  }
  // HQ helipad ring
  b.strokeStyle = 'rgba(255,255,255,0.35)'; b.lineWidth = 5; b.beginPath(); b.ellipse(HQ.x, HQ.y - 4, 92, 46, 0, 0, 6.283); b.stroke();
  // scenery: trees and rocks away from the road and the base
  chevrons = EDGES.map(e => pathPoints(e.pts, 64));
  if (scenery.length) return;      // trees stay put when the roads shift or the base grows
  const kinds = TH.kinds;
  for (let i = 0; i < 7000 && scenery.length < 800; i++) {
    const x = MX0 + 30 + R() * (MX1 - MX0 - 60), y = MY0 + 40 + R() * (MY1 - MY0 - 60);
    if (distToPath(x, y, true) < 120 || (x > C.x0 - 140 && x < C.x1 + 140 && y > C.y0 - 260 && y < EXP_Y1 + 60) || SPOTS.some(q => Math.hypot(q.x - x, q.y - y) < 110) || STEPS.some(q => q.kind === 'tower' && Math.hypot(q.x - x, q.y - y) < 110) || SITES.some(q => Math.abs(q.x - x) < BASE_W / 2 + 90 && Math.abs(q.y - y) < BASE_H / 2 + 120)) continue;
    if (scenery.some(s => Math.hypot(s.x - x, s.y - y) < 80)) continue;
    scenery.push({ k: kinds[Math.floor(R() * kinds.length)], x, y, w: 120 + R() * 50, flip: R() < 0.5 });
  }
}

// ---------- drawing ----------
function drawChevrons() {
  ctx.save();
  for (let r = 0; r < chevrons.length; r++) {
  if (!edgeOn(EDGES[r])) continue;
  const open = g.hotEdges.has(r), fresh = open && g.time - (g.hotT || -99) < 4;
  for (let i = 0; i < chevrons[r].length; i++) {
    const c = chevrons[r][i];
    if (!open) { if (i % 3) continue; ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a); ctx.scale(1, 0.8); ctx.globalAlpha = 0.25; ctx.fillStyle = '#5a4a3a'; ctx.beginPath(); ctx.moveTo(-10, -20); ctx.lineTo(8, 0); ctx.lineTo(-10, 20); ctx.lineTo(-22, 20); ctx.lineTo(-4, 0); ctx.lineTo(-22, -20); ctx.closePath(); ctx.fill(); ctx.restore(); continue; }
    const wave = fresh ? (Math.sin(g.time * 14) > 0 ? 1 : 0.2) : 0.45 + 0.55 * Math.max(0, Math.sin(g.time * 3 - i * 0.45));
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a); ctx.scale(1, 0.8);
    ctx.globalAlpha = 0.5 + 0.5 * wave;
    ctx.fillStyle = '#e8322e'; ctx.strokeStyle = 'rgba(80,0,0,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-10, -20); ctx.lineTo(8, 0); ctx.lineTo(-10, 20); ctx.lineTo(-22, 20); ctx.lineTo(-4, 0); ctx.lineTo(-22, -20); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  }
  ctx.restore();
}
function ring(x, y, r, col) {
  ctx.save(); ctx.fillStyle = col.replace('A', '0.22'); ctx.strokeStyle = col.replace('A', '0.95'); ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.45, 0, 0, 6.283); ctx.fill(); ctx.stroke(); ctx.restore();
}
function bar(x, y, w, h, f, col) {
  ctx.fillStyle = 'rgba(0,0,0,0.65)'; rr(ctx, x - w / 2 - 2, y - 2, w + 4, h + 4, 3); ctx.fill();
  ctx.fillStyle = col; rr(ctx, x - w / 2, y, Math.max(0.01, w * clamp(f, 0, 1)), h, 2); ctx.fill();
}
function coinIcon(x, y, r) {
  ctx.fillStyle = '#b07a10'; ctx.beginPath(); ctx.arc(x, y + r * 0.18, r, 0, 6.283); ctx.fill();
  const gr = ctx.createLinearGradient(x - r, y - r, x + r, y + r); gr.addColorStop(0, '#fff2a0'); gr.addColorStop(0.5, '#ffcc33'); gr.addColorStop(1, '#d99a1a');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#a86a00'; ctx.lineWidth = Math.max(1, r * 0.14); ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, 6.283); ctx.stroke();
}
function floorCoin(x, y, z) {
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(x + 1, y + 3, 8, 3.5, 0, 0, 6.283); ctx.fill();
  y -= z;
  if (strip('net_coin', (g.time * 12 + x * 0.37) % 9, 32, x, y - 6, 22, 22)) return;
  ctx.fillStyle = '#b07a10'; ctx.beginPath(); ctx.ellipse(x, y + 1.5, 9, 5.5, 0, 0, 6.283); ctx.fill();
  const gr = ctx.createLinearGradient(x - 9, y - 5, x + 9, y + 4); gr.addColorStop(0, '#fff6b8'); gr.addColorStop(0.5, '#ffcc33'); gr.addColorStop(1, '#d99a1a');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(x, y - 1, 9, 5.5, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#a86a00'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(x, y - 1, 5.5, 3.2, 0, 0, 6.283); ctx.stroke();
}
// wall blocks: a box with a lit top face and a shaded front face
const WALL_H = 44;
// first walls: a chain-link fence on a row of sandbags
function campBlock(x, y, w, d) {
  const top = y - WALL_H;
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 4, y + d - 2, w, 8);
  // fence posts and mesh
  ctx.strokeStyle = '#6d747c'; ctx.lineWidth = 3; for (let i = 2; i <= w; i += Math.max(18, w / Math.ceil(w / 34))) { ctx.beginPath(); ctx.moveTo(x + i, top + d + 20); ctx.lineTo(x + i, top - 4); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(175,182,190,0.75)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = -24; i < w; i += 8) { ctx.moveTo(x + Math.max(0, i), top + (i < 0 ? -i : 0)); ctx.lineTo(x + Math.min(w, i + 24), top + 24 - (i + 24 > w ? i + 24 - w : 0)); ctx.moveTo(x + Math.min(w, i + 24), top + (i + 24 > w ? i + 24 - w : 0)); ctx.lineTo(x + Math.max(0, i), top + 24 - (i < 0 ? -i : 0)); }
  ctx.stroke(); ctx.strokeStyle = '#7d848c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + w, top); ctx.stroke();
  // sandbags along the bottom and the top face
  for (let r = 0; r < 2; r++) for (let i = (r ? 8 : 0); i < w; i += 16) { const bx = x + i + 8, by = top + d + 30 + r * -8; ctx.fillStyle = r ? '#c9ad7a' : '#b39461'; ctx.strokeStyle = 'rgba(70,52,30,0.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(Math.min(bx, x + w - 6), by, 9, 6, 0, 0, 6.283); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = '#a88a58'; ctx.fillRect(x, y + d - 8, w, 6);
}
function fireBarrel(x, y) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 2, 13, 6, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#5a4a3a'; ctx.fillRect(x - 10, y - 26, 20, 26); ctx.fillStyle = '#3d3229'; ctx.fillRect(x - 10, y - 18, 20, 3); ctx.fillRect(x - 10, y - 8, 20, 3);
  const f = 1 + 0.15 * Math.sin(g.time * 14 + x);
  ctx.fillStyle = 'rgba(255,140,30,0.9)'; ctx.beginPath(); ctx.ellipse(x, y - 34 * f, 8, 13 * f, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = 'rgba(255,230,120,0.95)'; ctx.beginPath(); ctx.ellipse(x, y - 30, 4, 7 * f, 0, 0, 6.283); ctx.fill();
}
const WALL_COL = [null, ['#8d949d', '#5a616b', '#aeb5bd', '#c9ced4'], ['#77805a', '#454c33', '#98a175', '#b9c194'], ['#6c7552', '#3a402b', '#8a9369', '#abb488']];
function wallBlock(x, y, w, d, rise, lvl = 1) {
  if (rise < 1) { ctx.save(); ctx.translate(0, y + d); ctx.scale(1, Math.max(0.01, rise)); ctx.translate(0, -(y + d)); }
  if (lvl <= 1) { campBlock(x, y, w, d); if (rise < 1) ctx.restore(); return; }
  const top = y - WALL_H, col = (theme().walls || WALL_COL)[lvl];
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 4, y + d - 2, w, 8);
  const fr = ctx.createLinearGradient(0, top + d, 0, y + d); fr.addColorStop(0, col[0]); fr.addColorStop(1, col[1]);
  ctx.fillStyle = fr; ctx.fillRect(x, top + d, w, WALL_H);
  if (lvl >= 2) { ctx.fillStyle = 'rgba(20,30,45,0.5)'; for (let i = 7; i < w; i += 12) { ctx.fillRect(x + i, top + d + 6, 2.5, 2.5); ctx.fillRect(x + i, top + d + WALL_H - 16, 2.5, 2.5); } ctx.fillRect(x + w / 2 - 1, top + d + 4, 2, WALL_H - 14); }
  ctx.fillStyle = col[2]; ctx.fillRect(x, top, w, d);
  ctx.fillStyle = col[3]; ctx.fillRect(x, top, w, 3);
  if (theme().snow) { ctx.fillStyle = '#ffffff'; for (let i = 0; i < w; i += 12) { ctx.beginPath(); ctx.ellipse(x + i + 6, top + d + 1, 7, 4 + (i * 7 + x) % 4, 0, 0, 6.283); ctx.fill(); } }
  ctx.strokeStyle = 'rgba(30,34,42,0.55)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.75, top + 0.75, w - 1.5, d + WALL_H - 1.5);
  ctx.fillStyle = '#ffcc33'; ctx.fillRect(x, top + d + WALL_H - 9, w, 4);
  ctx.fillStyle = 'rgba(30,34,42,0.6)'; for (let i = 0; i < w; i += 14) ctx.fillRect(x + i + 4, top + d + WALL_H - 9, 6, 4);
  ctx.fillStyle = '#3b414c'; ctx.beginPath(); ctx.arc(x + 6, top + d + 7, 1.8, 0, 6.283); ctx.arc(x + w - 6, top + d + 7, 1.8, 0, 6.283); ctx.fill();
  if (lvl >= 3) {          // a row of steel spikes along the outer face
    for (let i = 5; i < w - 2; i += 10) { ctx.fillStyle = '#d8dee6'; ctx.strokeStyle = 'rgba(30,34,42,0.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + i - 4, top + 2); ctx.lineTo(x + i, top - 13); ctx.lineTo(x + i + 4, top + 2); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  }
  if (rise < 1) ctx.restore();
}
// split a section into 50-unit blocks
function secBlocks(q, fn) {
  if (q.w >= q.h) for (let x = q.x; x < q.x + q.w; x += 50) fn(x, q.y, Math.min(50, q.x + q.w - x), q.h);
  else for (let y = q.y; y < q.y + q.h; y += 50) fn(q.x, y, q.w, Math.min(50, q.y + q.h - y));
}
// rubble: a broken stump with jagged top, loose chunks around it
const RUBBLE = {};
function rubbleOf(x, y, w, d) {
  const key = x + ',' + y;
  if (RUBBLE[key]) return RUBBLE[key];
  const R = rng(Math.abs(Math.round(x * 31 + y * 17)) + 5), pts = [], n = 6;
  for (let i = 0; i <= n; i++) pts.push([x + w * i / n, 6 + R() * 18]);
  const chunks = [];
  for (let i = 0; i < 5; i++) chunks.push({ x: x + R() * w, y: y + d + R() * 26 - 6, s: 5 + R() * 8, a: R() * 6, c: R() < 0.5 ? '#7d858f' : '#5d646e' });
  return (RUBBLE[key] = { pts, chunks, fire: R() < 0.35, ph: R() * 6 });
}
function drawRubble(x, y, w, d) {
  const rb = rubbleOf(x, y, w, d), base = y + d;
  ctx.fillStyle = 'rgba(20,16,12,0.35)'; ctx.beginPath(); ctx.ellipse(x + w / 2, base, w * 0.65, 16, 0, 0, 6.283); ctx.fill();
  // broken stump
  ctx.fillStyle = '#6d747e'; ctx.beginPath(); ctx.moveTo(x, base);
  for (const [px, h] of rb.pts) ctx.lineTo(px, base - h);
  ctx.lineTo(x + w, base); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#9aa2ac'; ctx.beginPath(); ctx.moveTo(x, base - rb.pts[0][1]);
  for (const [px, h] of rb.pts) ctx.lineTo(px, base - h - 4);
  for (let i = rb.pts.length - 1; i >= 0; i--) ctx.lineTo(rb.pts[i][0], base - rb.pts[i][1]);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(25,25,30,0.6)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + w * 0.3, base); ctx.lineTo(x + w * 0.4, base - 10); ctx.lineTo(x + w * 0.35, base - 16); ctx.stroke();
  // bent rebar
  ctx.strokeStyle = '#5a3a24'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + w * 0.6, base - 12); ctx.quadraticCurveTo(x + w * 0.7, base - 34, x + w * 0.85, base - 30); ctx.stroke();
  for (const c of rb.chunks) { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a); ctx.fillStyle = c.c; ctx.fillRect(-c.s / 2, -c.s / 3, c.s, c.s * 0.66); ctx.restore(); }
  if (rb.fire) {
    // smoke rising from the ruins
    for (let i = 0; i < 3; i++) {
      const t = (g.time * 0.5 + rb.ph + i / 3) % 1;
      ctx.fillStyle = 'rgba(60,60,64,' + (0.35 * (1 - t)) + ')'; ctx.beginPath(); ctx.arc(x + w / 2 + Math.sin(t * 5 + rb.ph) * 8, base - 20 - t * 90, 8 + t * 18, 0, 6.283); ctx.fill();
    }
    drawArt('fx_fire', x + w / 2, base - 4, 70, { anim: 'burn', frame: Math.floor(g.time * 14 + rb.ph * 3) % 8 });
  }
}
function wallItems(items) {
  for (const q of SECTIONS) {
    if (!secLive(q)) continue;
    const up = g.walls.has(q.id), rise = up ? easeBack((g.wallPop[q.id] || 0) / 0.5) : 0, hp = g.wallHp[q.id], shake = hp && hp.hitT > 0 ? Math.sin(g.time * 60) * 2 : 0;
    const lvl = q.ob ? Math.max(g.wallLvl, (obOf(q.ob) || { lvl: 1 }).lvl) : g.wallLvl, block = (x, y, w, d) => items.push({ y: y + d, d: () => up ? wallBlock(x + shake, y, w, d, rise, lvl) : drawRubble(x, y, w, d) });
    if (q.cp) checkItems(items, q, up);
    else secBlocks(q, block);
    const br = up && !q.cp && (g.brace || {})[q.id]; if (br) items.push({ y: q.y + q.h + 1, d: () => drawBrace(q, br) });
  }
}
function drawGate(gid, ghost) {
  const G = GATES[gid], gt = g.gates[gid];
  ctx.save();
  if (ghost) ctx.globalAlpha *= 0.4;
  else if (gt.hp <= 0) {                                     // wreck
    ctx.fillStyle = '#4a4f57';
    for (let i = 0; i < 6; i++) { ctx.save(); ctx.translate(G.horiz ? G.x + 12 + i * 16 : G.x + 15 + (i % 2) * 6, G.horiz ? G.y + 14 + (i % 2) * 6 : G.y + 12 + i * 16); ctx.rotate(i * 0.7); ctx.fillRect(-9, -4, 18, 8); ctx.restore(); }
    ctx.restore(); return;
  } else {
    const p = easeBack((gt.pop += 0.016) / 0.4); ctx.translate(0, G.y + G.h); ctx.scale(1, p); ctx.translate(0, -(G.y + G.h));
    if (gt.hitT > 0) ctx.translate(Math.sin(g.time * 60) * 2, 0);
  }
  const el = ghost ? ghost === 'egate' : gt.electric, Hh = 52;
  const metal = (x, y, w, h) => { const fr = ctx.createLinearGradient(0, y, 0, y + h); fr.addColorStop(0, el ? '#5f6a48' : '#7a6a50'); fr.addColorStop(1, el ? '#33392a' : '#4a3d2a'); ctx.fillStyle = fr; ctx.fillRect(x, y, w, h); };
  const stripes = (x, y, w, h) => {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = '#ffcc33'; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#1c1f24';
    for (let i = -40; i < w + h + 40; i += 16) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + 8, y); ctx.lineTo(x + i + 16, y); ctx.lineTo(x + i + 8, y + h); ctx.fill(); }
    ctx.restore();
  };
  const post = (px, py) => {
    ctx.fillStyle = '#3b414c'; ctx.fillRect(px - 8, py - Hh - 12, 16, Hh + 14);
    ctx.fillStyle = el ? '#3fd0ff' : '#ffcc33'; ctx.fillRect(px - 5, py - Hh - 8, 10, 6);
    if (el) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(px, py - Hh - 18, 9 + Math.sin(g.time * 8) * 2, 'rgba(63,208,255,0.55)'); ctx.restore(); circle(px, py - Hh - 18, 5, '#bff4ff'); }
  };
  const arcs = (x0, y0, x1, y1) => {
    if (!el || ghost) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = 'rgba(120,220,255,0.85)'; ctx.lineWidth = 2;
    for (let k = 0; k < 2; k++) { ctx.beginPath(); ctx.moveTo(x0, y0); for (let i = 1; i < 8; i++) ctx.lineTo(x0 + (x1 - x0) * i / 8 + rand(-6, 6), y0 + (y1 - y0) * i / 8 + rand(-6, 6)); ctx.lineTo(x1, y1); ctx.stroke(); }
    ctx.restore();
  };
  if (G.horiz) {
    const x0 = G.x, x1 = G.x + G.w, by = G.y + G.h;
    post(x0 + 2, by); post(x1 - 2, by);
    metal(x0 + 8, by - Hh - 2, x1 - x0 - 16, Hh);
    stripes(x0 + 8, by - Hh + 6, x1 - x0 - 16, 12);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) { const bx = x0 + 18 + i * 22; ctx.beginPath(); ctx.moveTo(bx, by - Hh + 22); ctx.lineTo(bx, by - 4); ctx.stroke(); }
    arcs(x0 + 2, by - Hh - 18, x1 - 2, by - Hh - 18);
  } else {
    // seen from the side: a long top deck with stripes and a short front end
    const x = G.x, y0 = G.y, y1 = G.y + G.h;
    post(x + G.w / 2, y0 + 4);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 4, y0 + 4, G.w, G.h);
    metal(x + 2, y0 - Hh + 10, G.w - 4, G.h);
    stripes(x + 6, y0 - Hh + 16, G.w - 12, G.h - 12);
    metal(x + 2, y1 - Hh + 10, G.w - 4, Hh - 10);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.5; ctx.strokeRect(x + 2, y1 - Hh + 10, G.w - 4, Hh - 10);
    post(x + G.w / 2, y1 + 2);
    arcs(x + G.w / 2, y0 - Hh - 14, x + G.w / 2, y1 - Hh - 16);
  }
  ctx.restore();
}
// ---- Kenney Tower Defense Kit towers (CC0), rendered at 16 angles so they turn smoothly ----
const KT = { mg: { fw: 116, fh: 198, fx: 57.5, fy: 196 }, cannon: { fw: 104, fh: 213, fx: 52, fy: 211 } };
// where the ground is in a turret base image: its lowest solid row (Blender renders leave room below for barrels)
function footOf(im) {
  if (im._foot == null) {
    im._foot = im.height - 2;
    try { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, im.width, im.height).data;
      for (let y = im.height - 1; y > 0; y--) { let hit = false; for (let i = 0; i < im.width; i++) if (d[(y * im.width + i) * 4 + 3] > 128) { hit = true; break; } if (hit) { im._foot = y; break; } } } catch (e) {}
  }
  return im._foot;
}
function drawKT(s, ghost) {
  const K = KT[TOWER[s.type].kt], base = IMG['kt_' + TOWER[s.type].kt + '_base'], rot = IMG['kt_' + TOWER[s.type].kt + '_rot'];
  if (!base || !rot) return;
  const lvl = s.lvl || 1, sc = 0.64 * (1 + 0.06 * (lvl - 1)), a = s.aim == null ? s.ang : s.aim, kick = ghost ? 0 : (s.kick || 0);
  const fr = ((Math.round((a - Math.PI / 2) / (Math.PI * 2) * 16) % 16) + 16) % 16;
  ctx.save(); ctx.translate(s.x, s.y);
  if (!ghost) { const p = easeBack(s.pop / 0.45); ctx.scale(p, p); } else ctx.globalAlpha *= 0.45;
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(4, -2, 36, 14, 0, 0, 6.283); ctx.fill();
  ctx.scale(1 + kick * 0.04, 1 - kick * 0.05);
  const kb = K.fw / base.width, kr = K.fw / (rot.width / 16), bh = base.height * kb, rh = rot.height * kr, gy = footOf(base) * kb;   // any resolution, drawn at the usual size
  ctx.drawImage(base, -K.fw / 2 * sc, -gy * sc, K.fw * sc, bh * sc);
  ctx.drawImage(rot, fr * rot.width / 16, 0, rot.width / 16, rot.height, -K.fw / 2 * sc - Math.cos(a) * kick * 6, -gy * kr / kb * sc - Math.sin(a) * kick * 3, K.fw * sc, rh * sc);
  ctx.restore();
  if (!ghost && lvl > 1) for (let i = 0; i < lvl - 1; i++) { ctx.fillStyle = '#ffcc33'; ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 1.5; star(s.x - (lvl - 2) * 9 + i * 18, s.y + 14, 7); }
}
// ---- Machine Gun tower, drawn in code so the turret turns all the way round, kicks back and spins ----
const GK = 1.35, GUN_HEAD = 66;
const gunLen = s => s.lvl >= 2 ? 42 : 38;
function gunMuzzle(s, side) {
  const a = s.aim == null ? s.ang : s.aim, ca = Math.cos(a), sa = Math.sin(a) * 0.82, nx = -sa, ny = ca * 0.82;
  const o = s.lvl >= 2 ? 0 : side * 5, L = gunLen(s) + 4 - (s.kick || 0) * 6;
  return { x: s.x + GK * (ca * L + nx * o), y: s.y + GK * (-GUN_HEAD + sa * L + ny * o) };
}
function drawGunTower(s, ghost) {
  const lvl = s.lvl || 1, a = s.aim == null ? s.ang : s.aim, ca = Math.cos(a), sa = Math.sin(a) * 0.82;
  const pulse = 0.6 + 0.4 * Math.sin(g.time * 4 + s.x), kick = s.kick || 0;
  ctx.save(); ctx.translate(s.x, s.y);
  if (!ghost) { const p = easeBack(s.pop / 0.45); ctx.scale(p, p); } else ctx.globalAlpha *= 0.42;
  ctx.scale(GK, GK); ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(4, -4, 40, 15, 0, 0, 6.283); ctx.fill();
  octagon(0, -8, 38, 17); ctx.fillStyle = '#1c2230'; ctx.fill();
  ctx.fillStyle = '#2a3142'; ctx.fillRect(-36, -22, 72, 14);
  octagon(0, -22, 38, 17); const top = ctx.createLinearGradient(0, -39, 0, -5); top.addColorStop(0, '#6b7790'); top.addColorStop(1, '#3a4356'); ctx.fillStyle = top; ctx.fill();
  ctx.strokeStyle = '#d9a93a'; ctx.lineWidth = 2; ctx.stroke();
  for (const bx of [-24, 0, 24]) { ctx.fillStyle = 'rgba(63,208,255,' + pulse + ')'; ctx.fillRect(bx - 4, -18, 8, 6); }
  // column (squashes a little with every shot)
  const sq = 1 - kick * 0.06;
  ctx.save(); ctx.translate(0, -28); ctx.scale(1, sq); ctx.translate(0, 28);
  const col = ctx.createLinearGradient(-14, 0, 14, 0); col.addColorStop(0, '#2b3242'); col.addColorStop(0.5, '#556179'); col.addColorStop(1, '#232a38');
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-17, -28); ctx.lineTo(-12, -GUN_HEAD + 6); ctx.lineTo(12, -GUN_HEAD + 6); ctx.lineTo(17, -28); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#141820'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.5 * pulse) + ')'; ctx.fillRect(-2, -GUN_HEAD + 12, 4, 26);
  ctx.fillStyle = '#e0b040'; ctx.fillRect(-14, -34, 28, 3);
  // the whole head slides back along the barrel when it fires
  const hx = -ca * kick * 4, hy = -GUN_HEAD - sa * kick * 4;
  const drawBarrels = () => {
    const L = gunLen(s) - kick * 6, ex = ca * L, ey = sa * L, nx = -sa, ny = ca * 0.82;
    ctx.save(); ctx.translate(hx, hy); ctx.lineCap = 'round';
    if (lvl === 1) {
      for (const [o, b] of [[-5, 0], [5, 1]]) {
        const back = s.barrel === b ? kick * 5 : 0, bx = ex - ca * back, by = ey - sa * back;
        ctx.strokeStyle = '#1a1f2a'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(nx * o, ny * o); ctx.lineTo(bx + nx * o, by + ny * o); ctx.stroke();
        ctx.strokeStyle = '#4f5b72'; ctx.lineWidth = 5; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(nx * o - 1, ny * o - 2); ctx.lineTo(bx + nx * o - 1, by + ny * o - 2); ctx.stroke();
        ctx.fillStyle = '#0d1016'; ctx.beginPath(); ctx.arc(bx + nx * o, by + ny * o, 3.6, 0, 6.283); ctx.fill();
      }
    } else {
      ctx.strokeStyle = '#141820'; ctx.lineWidth = 17; ctx.beginPath(); ctx.moveTo(ca * 6, sa * 6); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = '#2f3748'; ctx.lineWidth = 14; ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const ph = (s.spin || 0) + i * Math.PI / 3, o = Math.sin(ph) * 5.5, front = Math.cos(ph) > 0;
        ctx.strokeStyle = front ? '#a8b6cf' : '#4a556b'; ctx.lineWidth = 2.8;
        ctx.beginPath(); ctx.moveTo(ca * 10 + nx * o, sa * 10 + ny * o); ctx.lineTo(ex + nx * o, ey + ny * o); ctx.stroke();
      }
      for (const t of [0.35, 0.8]) { ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ca * L * t + nx * 8, sa * L * t + ny * 8); ctx.lineTo(ca * L * t - nx * 8, sa * L * t - ny * 8); ctx.stroke(); }
      ctx.fillStyle = '#0d1016'; ctx.beginPath(); ctx.ellipse(ex, ey, 6, 6 * (0.6 + 0.4 * Math.abs(ca)), a, 0, 6.283); ctx.fill();
      ctx.strokeStyle = (s.spinV || 0) > 20 ? '#ff9a3a' : '#3fd0ff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (lvl >= 3) for (const o of [-15, 15]) {       // rocket pods
      const px = nx * o, py = ny * o - 4;
      ctx.fillStyle = '#2f3748'; ctx.fillRect(px - 6, py - 6, 12, 12); ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 1.5; ctx.strokeRect(px - 6, py - 6, 12, 12);
      ctx.fillStyle = '#ff4d3a'; for (const d of [-3, 3]) { ctx.beginPath(); ctx.arc(px + ca * 7 + d * 0.6, py + sa * 7 + d * 0.4, 2.4, 0, 6.283); ctx.fill(); }
    }
    ctx.restore();
  };
  if (sa < 0) drawBarrels();
  const head = ctx.createRadialGradient(hx - 6, hy - 8, 2, hx, hy, 22);
  head.addColorStop(0, '#8b97ad'); head.addColorStop(1, '#2a3142');
  ctx.fillStyle = head; ctx.beginPath(); ctx.ellipse(hx, hy, 20, 15, 0, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#141820'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(hx, hy + 2, 20, 15, 0, 0.2, Math.PI - 0.2); ctx.stroke();
  // the sensor eye glows brighter while it is locked on
  ctx.fillStyle = (s.spinV || 0) > 1 ? 'rgba(255,90,60,' + (0.7 + 0.3 * pulse) + ')' : 'rgba(63,208,255,' + (0.6 + 0.4 * pulse) + ')';
  ctx.beginPath(); ctx.ellipse(hx + ca * 9, hy + sa * 9 - 3, 5, 3.5, 0, 0, 6.283); ctx.fill();
  for (const side of [-1, 1]) {
    const px = hx - sa * 17 * side, py = hy + ca * 0.82 * 17 * side * 0.6;
    ctx.fillStyle = '#3a4356'; ctx.beginPath(); ctx.ellipse(px, py, 8, 10, a, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#e0b040'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  if (sa >= 0) drawBarrels();
  ctx.restore();
  ctx.restore();
  if (!ghost && lvl > 1) for (let i = 0; i < lvl - 1; i++) { ctx.fillStyle = '#ffcc33'; ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 1.5; star(s.x - (lvl - 2) * 9 + i * 18, s.y + 14, 7); }
}
const HEADS = { gun: 'mgun', mg: 'gat', cannon: 'cannon', missile: 'rocket', laser: 'beam', tesla: 'coil', light: 'slight' };
const HEAD_AT = { mgun: [56, 67], gat: [62, 67], cannon: [70, 63], rocket: [34, 67], beam: [44, 69], coil: [0, 119], slight: [16, 90] };   // where shots leave: forward, up
const headOf = s => s.type === 'gun' && s.lvl >= 2 ? 'gat' : HEADS[s.type];
const twScale = s => 1 + 0.06 * ((s.lvl || 1) - 1);
function headPos(s, side = 0) { const [r, h] = HEAD_AT[headOf(s)], k = twScale(s), a = s.aim == null ? s.ang : s.aim, q = r - (s.kick || 0) * 4; return { x: s.x + (Math.cos(a) * q - Math.sin(a) * side) * k, y: s.y - h * 0.82 * k + (Math.sin(a) * q + Math.cos(a) * side) * 0.57 * k }; }
function drawArmyTower(s, ghost) {
  const h = headOf(s), k = twScale(s) * (ghost ? 1 : easeBack(Math.min(1, (s.pop == null ? 1 : s.pop) / 0.45))), a = s.aim == null ? (s.ang == null ? -1.57 : s.ang) : s.aim, kick = ghost ? 0 : s.kick || 0, x = s.x, y = s.y;
  ctx.save(); if (ghost) ctx.globalAlpha *= 0.45;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 7, y + 3, (h === 'slight' ? 34 : 54) * k, (h === 'slight' ? 17 : 28) * k, 0, 0, 6.283); ctx.fill();
  if (h === 'slight') { vehFrame('slight_body', 0, x, y, k); vehFrame('slight_gun', dirOf(a, 16), x, y, k); }
  else { vehFrame('twbase_body', 0, x, y, k); if (h === 'coil') vehFrame('coil_body', 0, x, y, k); else { const r = kick * (h === 'cannon' ? 8 : 3); vehFrame(h + '_gun', dirOf(a, 16), x - Math.cos(a) * r, y - Math.sin(a) * r * 0.57, k); }
    if (h === 'coil' && !ghost) { const p = headPos(s), n = 0.5 + 0.5 * Math.sin(g.time * 9 + x); ctx.globalCompositeOperation = 'lighter'; circle(p.x, p.y + 28 * k, 12 + n * 6, 'rgba(120,220,255,0.35)'); ctx.strokeStyle = 'rgba(190,245,255,0.9)'; ctx.lineWidth = 2; for (let i = 0; i < 2; i++) { const q = g.time * 7 + i * 3.1 + x; ctx.beginPath(); ctx.moveTo(p.x, p.y + 28 * k); ctx.lineTo(p.x + Math.cos(q) * 13, p.y + 28 * k + Math.sin(q * 1.7) * 9); ctx.lineTo(p.x + Math.cos(q + 0.4) * 24, p.y + 32 * k + Math.sin(q * 1.3) * 13); ctx.stroke(); } } }
  ctx.restore();
  if (!ghost && s.lvl > 1) for (let i = 0; i < s.lvl - 1; i++) { ctx.fillStyle = '#ffcc33'; ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 1.5; star(x - (s.lvl - 2) * 9 + i * 18, y + 30, 7); }
}
function drawTower(s, ghost) {
  if (s.broken) { drawRubble(s.x - 40, s.y - 22, 80, 22); return; }
  if (!ghost && s.hitT > 0) { ctx.save(); ctx.translate(Math.sin(g.time * 60) * 2.5, 0); drawTower(Object.assign({}, s, { hitT: 0 }), false); ctx.restore(); return; }
  if (HEADS[s.type] && VEHS.twbase_body) return drawArmyTower(s, ghost);
  if (s.type === 'gun') return drawGunTower(s, ghost);
  if (s.type === 'sniper' || s.type === 'mortar' || s.type === 'light' || s.type === 'pill' || s.type === 'watch') return drawWarTower(s, ghost);
  if (TOWER[s.type].kt) return drawKT(s, ghost);
  const T = TOWER[s.type], art = s.type === 'gun' && s.lvl >= 2 ? 'tower_gatling' : T.art;
  const dx = Math.cos(s.ang), flip = T.face !== 0 && Math.abs(dx) > 0.05 && Math.sign(dx) !== T.face;
  ctx.save();
  if (!ghost) { const p = easeBack(s.pop / 0.45); ctx.translate(s.x, s.y); ctx.scale(p, p); ctx.translate(-s.x, -s.y); }
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(s.x + 4, s.y - 4, 42, 17, 0, 0, 6.283); ctx.fill();
  const firing = !ghost && s.fireT < 0.33, kick = ghost ? 0 : (s.kick || 0);
  ctx.save(); ctx.translate(s.x - Math.cos(s.ang) * kick * 5, s.y + 6); ctx.scale(1 + kick * 0.05, 1 - kick * 0.07 + (ghost ? 0 : Math.sin(g.time * 3 + s.x) * 0.008));
  drawArt(art, 0, 0, 160, { flip, alpha: ghost ? 0.42 : 1, anim: firing ? 'fire' : null, frame: Math.floor(s.fireT * 18) });
  ctx.restore();
  if (!ghost && s.lvl > 1) for (let i = 0; i < s.lvl - 1; i++) { ctx.fillStyle = '#ffcc33'; ctx.strokeStyle = '#7a4a00'; ctx.lineWidth = 1.5; star(s.x - (s.lvl - 2) * 9 + i * 18, s.y + 12, 7); }
  ctx.restore();
}
function star(x, y, r) { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } ctx.closePath(); ctx.fill(); ctx.stroke(); }
function drawBarracks(s, ghost) {
  ctx.save();
  if (!ghost) { const p = easeBack(s.pop / 0.45); ctx.translate(s.x, s.y); ctx.scale(p, p); ctx.translate(-s.x, -s.y); }
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(s.x + 4, s.y - 4, 46, 18, 0, 0, 6.283); ctx.fill();
  if (VEHS.barracks_body) vehFrame('barracks_body', 0, s.x, s.y - 14, 0.82, ghost ? 0.42 : undefined); else drawArt('struct_bunker', s.x, s.y + 6, 160, { alpha: ghost ? 0.42 : 1 });
  ctx.restore();
}
function drawTable(x, y, ghost, pop) {
  if (VEHS.bench_body) { const k = ghost ? 1 : easeBack(Math.min(1, pop / 0.45)); ctx.save(); if (ghost) ctx.globalAlpha *= 0.42; ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 6, y - 4, 58, 18, 0, 0, 6.283); ctx.fill(); vehFrame('bench_body', 0, x, y - 10, k);
    // a glint runs over the next gun
    if (!ghost) { const t = (g.time * 0.5) % 1; ctx.globalCompositeOperation = 'lighter'; circle(x - 26 + t * 60, y - 44, 7 * Math.sin(t * 3.14) + 0.1, 'rgba(255,225,130,0.55)'); } ctx.restore(); return; }
  ctx.save(); if (ghost) ctx.globalAlpha *= 0.42;
  else { const p = easeBack(pop / 0.45); ctx.translate(x, y); ctx.scale(p, p); ctx.translate(-x, -y); }
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 4, y - 2, 52, 16, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#3b414c'; for (const lx of [-40, 34]) ctx.fillRect(x + lx, y - 30, 6, 30);
  ctx.fillStyle = '#6b4a2e'; ctx.fillRect(x - 48, y - 40, 96, 12);
  ctx.fillStyle = '#9b6e44'; ctx.beginPath(); ctx.moveTo(x - 48, y - 40); ctx.lineTo(x - 38, y - 58); ctx.lineTo(x + 52, y - 58); ctx.lineTo(x + 48, y - 40); ctx.closePath(); ctx.fill();
  // the next gun lies on the table, glowing
  const glow = 0.5 + 0.5 * Math.sin(g.time * 4);
  ctx.save(); ctx.translate(x + 4, y - 50); ctx.rotate(-0.12);
  ctx.shadowColor = '#ffd34d'; ctx.shadowBlur = ghost ? 0 : 10 + glow * 8;
  ctx.fillStyle = '#20242c'; ctx.fillRect(-32, -4, 54, 8); ctx.fillRect(14, -2, 22, 4); ctx.fillRect(-14, 3, 8, 10); ctx.fillRect(-34, -3, 8, 12);
  ctx.fillStyle = '#ffcc33'; ctx.fillRect(-20, -3, 20, 2);
  ctx.restore();
  ctx.restore();
}
const hqScale = b => b ? 0.84 : 0.86 + 0.014 * shelterCount();
function drawArmyHQ(b) {
  const x = b ? b.x : HQ.x, y = (b ? b.y : HQ.y) - 34, hit = b ? b.hitT > 0 : g.hq.hitT > 0, k = hqScale(b) * (b ? easeBack(Math.min(1, b.pop / 0.45)) : 1), X = x + (hit ? Math.sin(g.time * 70) * 2 : 0);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 10, y + 16, 104 * k, 50 * k, 0, 0, 6.283); ctx.fill();
  vehFrame('hq_body', 0, X, y, k);
  // flag on the roof
  const fx = X + 66 * k, fy = y - 96 * k; ctx.strokeStyle = '#2a2a26'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 58); ctx.stroke();
  const w = Math.sin(g.time * 5) * 3; ctx.fillStyle = b ? '#d8a93a' : '#c8322a'; ctx.strokeStyle = 'rgba(24,22,16,0.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(fx, fy - 58); ctx.quadraticCurveTo(fx + 16, fy - 62 + w, fx + 34, fy - 55 + w); ctx.lineTo(fx + 34, fy - 36 + w); ctx.quadraticCurveTo(fx + 16, fy - 42 + w, fx, fy - 37); ctx.closePath(); ctx.fill(); ctx.stroke();
}
function drawHQ(b) {
  if (VEHS.hq_body) return drawArmyHQ(b);   // b: a home base's HQ (no b: the main HQ)
  const x = b ? b.x : HQ.x, fy = b ? b.y : HQ.y, pulse = 0.6 + 0.4 * Math.sin(g.time * 3), hit = b ? b.hitT > 0 : g.hq.hitT > 0;
  ctx.save(); ctx.translate(x + (hit ? Math.sin(g.time * 70) * 2 : 0), fy); ctx.lineJoin = 'round';
  if (b) { const p = easeBack(Math.min(1, b.pop / 0.45)); ctx.scale(0.9 * p, 0.9 * p); }
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(6, -6, 70, 26, 0, 0, 6.283); ctx.fill();
  octagon(0, -12, 64, 26); ctx.fillStyle = '#1c2230'; ctx.fill();
  ctx.fillStyle = '#2a3142'; ctx.fillRect(-61, -34, 122, 22);
  octagon(0, -34, 64, 26); const top = ctx.createLinearGradient(0, -60, 0, -8); top.addColorStop(0, '#7a869e'); top.addColorStop(1, '#3a4356'); ctx.fillStyle = top; ctx.fill();
  ctx.strokeStyle = '#d9a93a'; ctx.lineWidth = 2.5; ctx.stroke();
  const wall = ctx.createLinearGradient(-40, 0, 40, 0); wall.addColorStop(0, '#3a4356'); wall.addColorStop(0.5, '#6b7790'); wall.addColorStop(1, '#2f3748');
  ctx.fillStyle = wall; rr(ctx, -40, -104, 80, 70, 8); ctx.fill(); ctx.strokeStyle = '#141820'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#1c2230'; rr(ctx, -15, -62, 30, 28, 4); ctx.fill();
  ctx.fillStyle = 'rgba(63,208,255,' + pulse + ')'; ctx.fillRect(-12, -59, 24, 4);
  for (const wx of [-32, 18]) { ctx.fillStyle = 'rgba(63,208,255,' + (0.5 + 0.5 * pulse) + ')'; ctx.fillRect(wx, -94, 14, 16); }
  // every restored shelter floor adds a lit storey to the tower
  const ns = b ? 0 : shelterCount();
  for (let k = 0; k < ns; k++) {
    const sy = -104 - (k + 1) * 30, rm = ROOMS.filter(r => roomOn(r.id))[k];
    ctx.fillStyle = '#e0b040'; ctx.fillRect(-40, sy + 26, 80, 4);
    ctx.fillStyle = wall; rr(ctx, -36, sy, 72, 28, 4); ctx.fill(); ctx.strokeStyle = '#141820'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = rm.light; ctx.globalAlpha = 0.6 + 0.4 * pulse; for (const wx of [-26, -6, 14]) ctx.fillRect(wx, sy + 7, 12, 12); ctx.globalAlpha = 1;
  }
  ctx.translate(0, -ns * 30);
  ctx.fillStyle = '#e0b040'; ctx.fillRect(-40, -108, 80, 6);
  ctx.fillStyle = '#4a5568'; ctx.beginPath(); ctx.ellipse(0, -108, 26, 13, 0, Math.PI, 0); ctx.fill();
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; circle(0, -114, 8 + pulse * 4, 'rgba(63,208,255,0.5)'); ctx.restore();
  ctx.strokeStyle = '#2a3142'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(22, -110); ctx.lineTo(22, -160); ctx.stroke();
  ctx.fillStyle = '#3fd0ff'; ctx.beginPath(); ctx.moveTo(22, -160); ctx.lineTo(52 + Math.sin(g.time * 5) * 3, -152); ctx.lineTo(22, -144); ctx.fill();
  ctx.restore();
}
function drawPad(p) {
  const paid = g.paid[p.id] || 0, f = paid / p.cost, pulse = 0.5 + 0.5 * Math.sin(g.time * 5);
  const h = g.hero, on = !h.dead && Math.abs(h.x - p.x) <= 38 && Math.abs(h.y - p.y) <= 38;
  const s = 70, x = p.x - s / 2, y = p.y - s / 2 * 0.6, hh = s * 0.6;
  ctx.save();
  ctx.shadowColor = '#ffe680'; ctx.shadowBlur = 14 + pulse * 10;
  ctx.fillStyle = on ? 'rgba(255,240,170,0.42)' : 'rgba(255,255,255,0.26)'; rr(ctx, x, y, s, hh, 10); ctx.fill();
  ctx.shadowBlur = 0;
  if (f > 0) { ctx.save(); rr(ctx, x, y, s, hh, 10); ctx.clip(); ctx.fillStyle = 'rgba(255,204,51,0.75)'; ctx.fillRect(x, y + hh * (1 - f), s, hh * f); ctx.restore(); }
  ctx.strokeStyle = 'rgba(255,255,255,' + (0.7 + 0.3 * pulse) + ')'; ctx.lineWidth = 3; ctx.setLineDash([12, 7]); ctx.lineDashOffset = -g.time * 30;
  rr(ctx, x, y, s, hh, 10); ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();
}
function drawPadGhost(p) {
  if (p.kind === 'tower') drawTower({ type: p.type, x: p.x, y: p.y, ang: -Math.PI / 2 + Math.sin(g.time) * 0.6, lvl: 1 }, true);
  else if (p.kind === 'wall' || p.kind === 'rewall') { const q = SEC[p.wid || p.id]; ctx.save(); ctx.globalAlpha *= 0.45; secBlocks(q, (x, y, w, d) => wallBlock(x, y, w, d, 1, g.wallLvl)); ctx.restore(); }
  else if (p.kind === 'wallup') { ctx.save(); ctx.globalAlpha *= 0.5 + 0.2 * Math.sin(g.time * 4); wallBlock(p.x - 40, p.y - 40, 80, 30, 1, p.lvl); ctx.restore(); }
  else if (p.kind === 'squad2') drawBarracks({ x: p.x, y: p.y }, true);
  else if (p.kind === 'kennel') drawKennel(p.x, p.y, true);
  else if (p.kind === 'post') { ctx.save(); ctx.globalAlpha *= 0.45; drawPost({ x: p.x, y: p.y, pop: 1 }); ctx.restore(); }
  else if (p.kind === 'gate' || p.kind === 'repair') drawGate(p.gid, g.electric ? 'egate' : 'gate');
  else if (p.kind === 'egate') { for (const gid in g.gates) if (g.gates[gid].hp > 0) drawGate(gid, 'egate'); }
  else if (p.kind === 'squad') drawBarracks({ x: p.x, y: p.y }, true);
  else if (p.kind === 'table') drawTable(TABLE_POS.x, TABLE_POS.y, true);
}
function drawPadLabel(p) {
  if (p.spot && Math.hypot(p.x - g.hero.x, p.y - g.hero.y) > 520) return;
  const left = p.cost - (g.paid[p.id] || 0), afford = g.coins >= left;
  const txt = String(left), bob = Math.sin(g.time * 4) * 4;
  ctx.font = '900 22px system-ui'; const tw = ctx.measureText(txt).width, w = tw + 40, x = p.x - w / 2, y = p.y + 22;
  ctx.fillStyle = 'rgba(10,14,20,0.78)'; rr(ctx, x, y, w, 30, 15); ctx.fill();
  coinIcon(x + 16, y + 15, 9);
  ctx.fillStyle = afford ? '#ffe680' : '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x + 30, y + 16);
  if (/^(expand|wallup|fixtower|rewall|squadup|squad2|egate|table|squad|repair|post|fwdsite|fsquad|obkit|obup|oblink)$/.test(p.kind)) { ctx.font = '900 17px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(p.name, p.x, y + 48); ctx.fillStyle = '#fff'; ctx.fillText(p.name, p.x, y + 48); }
  ctx.textBaseline = 'alphabetic';
  // bouncing arrow over the pad when you can afford it
  if (!p.spot && (afford || g.built === 0)) {
    const ay = p.y - 70 + bob - (p.kind === 'tower' || p.kind === 'squad' ? 90 : 0);
    ctx.fillStyle = '#7dff6a'; ctx.strokeStyle = '#1a4a12'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(p.x - 16, ay - 18); ctx.lineTo(p.x + 16, ay - 18); ctx.lineTo(p.x + 16, ay - 2); ctx.lineTo(p.x + 28, ay - 2); ctx.lineTo(p.x, ay + 22); ctx.lineTo(p.x - 28, ay - 2); ctx.lineTo(p.x - 16, ay - 2); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
}
function drawZombie(z) {
  if (z.type === 'nest') return drawNest(z);
  if (z.type === 'exploder' && Math.sin(g.time * 18 + z.off) > 0) { ctx.fillStyle = 'rgba(255,90,0,0.35)'; ctx.beginPath(); ctx.arc(z.x, z.y - z.w * 0.5, z.w * 0.5, 0, 6.283); ctx.fill(); }   // fizzing fuse glow
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(z.x, z.y, z.w * 0.36, z.w * 0.13, 0, 0, 6.283); ctx.fill();
  drawChar(z.type, z.x, z.y, z.w, Math.floor(z.walk), z.ang, z.hitT > 0, { u: z, zed: true });
  if ((z.type === 'brute' || z.type === 'boss' || z.type === 'wrecker') && z.hp < z.max) bar(z.x, z.y - z.w * 1.45, z.type === 'boss' ? 90 : 46, z.type === 'boss' ? 8 : 5, z.hp / z.max, '#ff4a3a');
}
function drawCorpse(c) {
  const a = 1 - Math.max(0, c.t - 1.4) / 0.8;
  ctx.save(); ctx.globalAlpha = a; ctx.translate(c.x, c.y); ctx.rotate(Math.cos(c.ang) < 0 ? -1.4 : 1.4); ctx.scale(1, 0.8);
  drawChar(c.type, 0, c.w * 0.25, c.w, 0, c.ang, false);
  ctx.restore();
}
function drawHero() {
  const h = g.hero;
  if (h.dead || fly) return;
  // the commander: gold ring at his feet so he stands out in a crowd
  ctx.save(); ctx.strokeStyle = 'rgba(255,210,74,0.85)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(h.x, h.y, 22, 9, 0, 0, 6.283); ctx.stroke(); ctx.restore();
  drawChar(CH.commander ? 'commander' : 'hero', h.x, h.y, 56, Math.floor(h.walk), h.ang, h.hitT > 0, { u: h, gear: 'commander' });
}
// who wears what: green = main base, desert = forward and home bases, white = base heroes, grey = car crews, teal = trenches, navy = the LT
const roleSkin = s => s.chief ? 'elite' : s.home && s.home.ob ? 'soldier2' : 'soldier1';
function drawSoldier(s) {
  if (s.hp <= 0) return;
  drawChar(roleSkin(s), s.x, s.y, s.chief ? 54 : 46, Math.floor(s.walk), s.ang, false, { u: s });
}
function drawFx() {
  for (const t of g.tracers) {
    ctx.globalAlpha = 1 - t.t / 0.07; ctx.strokeStyle = t.col; ctx.lineWidth = 3;
    const k = 0.35, sx = t.x0 + (t.x1 - t.x0) * (t.t / 0.07) * (1 - k), sy = t.y0 + (t.y1 - t.y0) * (t.t / 0.07) * (1 - k);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(t.x1, t.y1); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const s of g.structs) if (s.beam) {
    const z = s.beam, p0 = headPos(s), x0 = p0.x, y0 = p0.y;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(80,200,255,0.5)'; ctx.lineWidth = 10 + Math.sin(g.time * 40) * 2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(z.x, z.y - z.w * 0.5); ctx.stroke();
    ctx.strokeStyle = '#e6fbff'; ctx.lineWidth = 3; ctx.stroke(); circle(z.x, z.y - z.w * 0.5, 10, 'rgba(120,220,255,0.6)');
    ctx.restore();
  }
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const b of g.bolts) {
    ctx.globalAlpha = 1 - b.t / 0.14; ctx.strokeStyle = '#9fe8ff'; ctx.lineWidth = 3;
    ctx.beginPath(); b.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  ctx.restore(); ctx.globalAlpha = 1;
  for (const m of g.missiles) {
    if (m.lob) { ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(m.x, m.gy, 7, 3, 0, 0, 6.283); ctx.fill(); circle(m.x, m.y, 7, '#22262e'); circle(m.x - 2, m.y - 2, 2.5, 'rgba(255,255,255,0.5)'); continue; }
    ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.ang);
    ctx.fillStyle = 'rgba(255,170,60,0.7)'; ctx.beginPath(); ctx.ellipse(-14, 0, 10, 4, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#e8e8e8'; ctx.fillRect(-8, -3, 16, 6); ctx.fillStyle = '#ff4040'; ctx.beginPath(); ctx.moveTo(8, -3); ctx.lineTo(14, 0); ctx.lineTo(8, 3); ctx.fill();
    ctx.restore();
  }
  for (const f of g.fx) {
    const k = f.t / f.life;
    if (f.k === 'mflash') { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(f.x, f.y); ctx.rotate(f.a); ctx.scale(1, 0.75); if (!strip('net_flash', f.f, 96, f.sz * 0.42, 0, f.sz, f.sz, 0, 1 - k * 0.5)) circle(0, 0, 9, 'rgba(255,220,120,0.85)'); ctx.restore(); }
    else if (f.k === 'blood') strip('net_blood', k * 6, 80, f.x, f.y, f.sz * (f.flip ? -0.8 : 0.8), f.sz, 0, 0.9);
    else if (f.k === 'shell') { ctx.save(); ctx.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3; ctx.translate(f.x, f.y - f.z); ctx.rotate(f.rot); ctx.fillStyle = '#e8b43a'; ctx.fillRect(-3, -1.5, 6, 3); ctx.fillStyle = '#9a6a10'; ctx.fillRect(1.5, -1.5, 1.5, 3); ctx.restore(); }
    else if (f.k === 'acid') { ctx.fillStyle = 'rgba(160,255,40,' + (0.7 * (1 - k)) + ')'; for (let i = 0; i < 5; i++) { const a = i * 1.26 + f.x; ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * k * 26, f.y - 20 + Math.sin(a) * k * 14, 9 * (1 - k * 0.5), 0, 6.283); ctx.fill(); } }
    else if (f.k === 'smoke' || f.k === 'dust') { if (f.t < 0) continue; const c = f.k === 'dust' ? '190,170,140' : '170,170,175'; ctx.fillStyle = 'rgba(' + c + ',' + (0.5 * (1 - k)) + ')'; ctx.beginPath(); ctx.arc(f.x, f.y - k * 30, (f.sz || 22) * (0.6 + k), 0, 6.283); ctx.fill(); }
    else if (f.k === 'boom') { drawArt('fx_explosion', f.x, f.y + f.r * 0.1, f.r * 1.6, { anim: 'explode', frame: Math.floor(f.t * 20) }); const kk = 'net_boom' + (f.v || 1); ctx.save(); ctx.globalCompositeOperation = 'lighter'; strip(kk, k * stripN(kk, 160), 160, f.x, f.y - f.r * 0.3, f.r * 1.5, f.r * 1.5); ctx.restore(); }
    else if (f.k === 'spark') { ctx.globalAlpha = 1 - k; ctx.fillStyle = '#ffe680'; star(f.x, f.y, 6); ctx.globalAlpha = 1; }
    else if (f.k === 'pillar') {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      const a = Math.sin(Math.PI * Math.min(1, k * 1.3)), w = 70 * (1 - k * 0.4);
      const gr = ctx.createLinearGradient(f.x - w, 0, f.x + w, 0);
      gr.addColorStop(0, 'rgba(255,200,60,0)'); gr.addColorStop(0.5, 'rgba(255,230,140,' + 0.85 * a + ')'); gr.addColorStop(1, 'rgba(255,200,60,0)');
      ctx.fillStyle = gr; ctx.fillRect(f.x - w, f.y - 420, w * 2, 430);
      ctx.strokeStyle = 'rgba(255,230,140,' + a + ')'; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(f.x, f.y, 40 + 60 * k, (40 + 60 * k) * 0.45, 0, 0, 6.283); ctx.stroke();
      ctx.restore();
    }
  }
  // coins flying from the hero into a pad, in an arc
  for (const a of g.arcs) {
    const k = a.t / a.dur, x = a.x0 + (a.x1 - a.x0) * k, y = a.y0 + (a.y1 - a.y0) * k - Math.sin(Math.PI * k) * 70;
    if (!strip('net_coin', (g.time * 16 + a.x1) % 9, 32, x, y, 20, 20)) coinIcon(x, y, 8);
  }
  for (const t of g.texts) {
    ctx.globalAlpha = 1 - Math.max(0, t.t - 0.9) / 0.4;
    ctx.font = '900 26px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#3a2400'; ctx.fillStyle = '#ffe680';
    ctx.strokeText(t.text, t.x, t.y - t.t * 40); ctx.fillText(t.text, t.x, t.y - t.t * 40);
  }
  ctx.globalAlpha = 1;
}
// ground markings: drawn flat on the ground (into the 3D ground texture when the 3D view is on)
function groundLayer(pads, R) {
  for (const d of g.decals) { const im = IMG[d.im]; if (!im) continue; ctx.save(); ctx.globalAlpha = 0.55; ctx.translate(d.x, d.y); ctx.rotate(d.a); ctx.scale(d.s, d.s * 0.6); ctx.drawImage(im, -im.width / 2, -im.height / 2); ctx.restore(); }
  drawInfection();
  drawChevrons();
  drawFwdGround();
  drawHelipad();
  drawCarGround();
  drawTrenchGround();
  drawDigs(); drawWires();
  drawFortLinks();
  drawOrders();
  for (const p of pads) if (p.kind === 'expand') { ctx.save(); ctx.strokeStyle = 'rgba(125,255,106,' + (0.5 + 0.3 * Math.sin(g.time * 4)) + ')'; ctx.lineWidth = 6; ctx.setLineDash([22, 14]); ctx.lineDashOffset = -g.time * 40; ctx.strokeRect(C.x0, C.y1, C.x1 - C.x0, EXP_Y1 - C.y1); ctx.fillStyle = 'rgba(125,255,106,0.08)'; ctx.fillRect(C.x0, C.y1, C.x1 - C.x0, EXP_Y1 - C.y1); ctx.restore(); }
  for (const p of pads) if (p.kind === 'site') { const B = obBox(p.x, p.y, BASE_W, BASE_H); ctx.save(); ctx.strokeStyle = 'rgba(125,255,106,' + (0.5 + 0.3 * Math.sin(g.time * 4)) + ')'; ctx.lineWidth = 7; ctx.setLineDash([26, 16]); ctx.lineDashOffset = -g.time * 40; ctx.strokeRect(B.x0, B.y0, BASE_W, BASE_H); ctx.fillStyle = 'rgba(125,255,106,0.07)'; ctx.fillRect(B.x0, B.y0, BASE_W, BASE_H); ctx.restore(); }
  for (const p of pads) drawPad(p);
  const body3d = n => window.R3D && R3D.ok && R3D.has && R3D.has(n);     // these fall over as 3D models instead
  for (const c of g.corpses) if (!body3d('zombie_' + c.type)) drawCorpse(c);
  if (!R) for (const c of g.coins_) floorCoin(c.x, c.y, c.z);
  // green rings under your people
  if (!g.hero.dead) ring(g.hero.x, g.hero.y, 26, 'rgba(90,255,90,A)');
  for (const s of g.soldiers) if (s.hp > 0) ring(s.x, s.y, s.chief ? 28 : 20, s.chief ? 'rgba(255,210,74,A)' : 'rgba(90,255,90,A)');
}
const NO_GHOST = /^(up|weapon|squadup|fixtower|expand|fwdsite|obkit|obup|oblink)$/;
const hasGhost = p => !NO_GHOST.test(p.kind);
const ghostY = p => p.kind === 'gate' || p.kind === 'repair' ? GATES[p.gid].y + GATES[p.gid].h + 2 : p.kind === 'egate' ? GATES.N.y + GATES.N.h + 2 : p.kind === 'table' ? TABLE_POS.y : p.kind === 'wall' ? SEC[p.id].y + SEC[p.id].h + 1 : p.kind === 'rewall' ? SEC[p.wid].y + SEC[p.wid].h + 1 : p.y - 30;
// 3D view: the overlay canvas is squashed to match the tilted ground, so stand things back up around their foot
function upright(y, cs, fn) { ctx.save(); ctx.translate(0, y); ctx.scale(1, 1 / cs); ctx.translate(0, -y); fn(); ctx.restore(); }
function uprightText(cs) {
  const P = CanvasRenderingContext2D.prototype, c = ctx;
  if (!cs) { delete c.fillText; delete c.strokeText; return; }
  for (const k of ['fillText', 'strokeText']) c[k] = (t, x, y, m) => { c.save(); c.translate(x, y); c.scale(1, 1 / cs); m == null ? P[k].call(c, t, 0, 0) : P[k].call(c, t, 0, 0, m); c.restore(); };
}
function drawWorld() {
  const sh = g.shake > 0 ? g.shake * 18 : 0, R = !!(window.R3D && R3D.ok), cs = R ? R3D.cos : 1;
  const ox = g.cam.x + rand(-sh, sh), oy = g.cam.y + rand(-sh, sh);
  ctx.save();
  ctx.scale(ZOOM, ZOOM * cs);
  ctx.translate(-ox, -oy);
  const vx = g.cam.x, vy = g.cam.y, vw = viewW(), vh = viewHh() / cs;
  const pads = state === 'play' || state === 'pause' ? currentPads() : [];
  if (R) {
    // the 3D view: ground markings go into the ground texture, the scene renders behind this canvas
    if (!(R3D.groundSkip && R3D.groundSkip())) { const main = ctx; ctx = R3D.groundCtx(ox, oy, vw, vh); groundLayer(pads, true); ctx = main; }
    R3D.render(g, ox, oy, vw, vh, pads);
    for (const p of pads) if (hasGhost(p)) { const y = ghostY(p); upright(y, cs, () => drawPadGhost(p)); }
    // people and zombies: the same drawn characters as the 2D view, standing up in the 3D scene
    g.sprites3d = true;
    const ppl = [], inV = (x, y) => x > vx - 120 && x < vx + vw + 120 && y > vy - 60 && y < vy + vh + 200;
    const has = n => R3D.has && R3D.has(n);
    for (const z of g.zombies) if (z.type !== 'nest' && inV(z.x, z.y) && !has(z.giant && has('zombie_king') ? 'zombie_king' : 'zombie_' + z.type)) ppl.push({ y: z.y, d: () => drawZombie(z) });
    // your soldiers are 3D troopers; the commander keeps his gold ring on the ground
    if (!g.hero.dead) { const h = g.hero; ppl.push({ y: h.y - 1, d: () => { ctx.save(); ctx.strokeStyle = 'rgba(255,210,74,0.85)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(h.x, h.y, 22, 9, 0, 0, 6.283); ctx.stroke(); ctx.restore(); } }); }
    // trees, bushes and rocks: the 2D art, standing up
    // the 3D scene sits behind this canvas, so thin out trees that stand behind a vehicle
    const big3d = [...Object.values(g.units || {}).filter(u => u.hp > 0 && u.k !== 'drone'), g.car && g.car.st !== 'wreck' ? g.car : null].filter(Boolean);
    if (R3D.flatScenery) for (const t of scenery) if (inV(t.x, t.y)) ppl.push({ y: t.y, d: () => drawArt(themeArt(t.k), t.x, t.y, t.w, { flip: t.flip, alpha: flat3d() && big3d.some(u => t.y < u.y + 10 && t.y > u.y - 90 && Math.abs(t.x - u.x) < 80) ? 0.25 : undefined }) });
    if (!flat3d()) gearItems(ppl);
    ppl.sort((a, b) => a.y - b.y); for (const it of ppl) upright(it.y, cs, it.d);
    uprightText(cs);
  } else {
    ctx.fillStyle = theme().edge; ctx.fillRect(vx - 40, vy - 40, vw + 80, vh + 80);
    const sx = Math.max(MX0, vx), sy = Math.max(MY0, vy), sw = Math.min(MX1 - sx, vw + 2), shh = Math.min(MY1 - sy, vh + 2);
    ctx.drawImage(bg, (sx - MX0) * BGS, (sy - MY0) * BGS, sw * BGS, shh * BGS, sx, sy, sw, shh);
    groundLayer(pads, false);
    // depth-sorted things
    const items = [];
    wallItems(items);
    for (const gid in g.gates) if (!linkOpen(gid)) items.push({ y: GATES[gid].y + GATES[gid].h + 1, d: () => drawGate(gid, false) });
    items.push({ y: HQ.y, d: () => drawHQ() });
    if (g.wallLvl <= 1) for (const [bx, by] of BARRELS) items.push({ y: by, d: () => fireBarrel(bx, by) });
    for (const s of g.structs) items.push({ y: s.y, d: () => s.carried ? (ctx.save(), ctx.globalAlpha = 0.65, drawTower(s), ctx.restore()) : s.kind === 'bhq' ? (s.broken ? drawRubble(s.x - 70, s.y - 30, 140, 30) : drawHQ(s)) : s.kind === 'post' ? drawPost(s) : s.kind === 'tower' ? drawTower(s) : s.kind === 'barracks' ? drawBarracks(s) : s.kind === 'kennel' ? drawKennel(s.x, s.y, false) : drawTable(s.x, s.y, false, s.pop) });
    for (const z of g.zombies) items.push({ y: z.y, d: () => drawZombie(z) });
    for (const s of g.soldiers) items.push({ y: s.y, d: () => drawSoldier(s) });
    items.push({ y: g.hero.y, d: drawHero });
    gearItems(items); folkItems(items);
    for (const t of scenery) if (t.x > vx - 120 && t.x < vx + vw + 120 && t.y > vy - 40 && t.y < vy + vh + 260) items.push({ y: t.y, d: () => drawArt(themeArt(t.k), t.x, t.y, t.w, { flip: t.flip }) });
    for (const p of pads) if (hasGhost(p)) items.push({ y: ghostY(p), d: () => drawPadGhost(p) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.d();
  }
  drawFx();
  drawGlobs();
  drawPlane();
  drawTrenchMen(cs);
  drawLt(cs);
  drawDogs(cs);
  drawGear(cs);
  if (R) for (const s of g.structs) if (s.kind === 'kennel') upright(s.y, cs, () => drawKennel(s.x, s.y, false));
  drawCar(cs);
  drawHeli(cs); drawNetSupport(cs);
  if (state !== 'fly') drawFolkMarks();
  drawFog(vx, vy, vw, vh);
  drawPick(); drawDigPlan(); drawFlyWorld();
  // bars and labels on top
  const h = g.hero;
  if (!h.dead && !fly) bar(h.x, h.y - 80, 56, 7, h.hp / h.max, '#5bea4a');
  for (const s of g.soldiers) if (s.hp > 0 && s.hp < s.max && !s.chief) bar(s.x, s.y - 64, 36, 5, s.hp / s.max, '#5bea4a');
  for (const s of g.soldiers) if (isMain(s) && s.hp > 0 && card(s.i).role !== 'rifle') { ctx.font = '15px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText(roleOf(s).ic, s.x, s.y - 70); }
  for (const s of g.soldiers) if (s.chief && s.hp > 0) { bar(s.x, s.y - 80, 50, 6, s.hp / s.max, '#ffd24a'); ctx.font = '900 16px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; const nm = (s.i === STONE_ID && !g.stoneGo ? '🛡 ' : '★ ') + (s.name || s.home.ob.n.split(' ')[0] + ' HERO'); ctx.strokeText(nm, s.x, s.y - 90); ctx.fillStyle = '#ffd24a'; ctx.fillText(nm, s.x, s.y - 90); }
  for (const gid in g.gates) { const gt = g.gates[gid], G = GATES[gid]; if (gt.hp > 0 && !linkOpen(gid)) bar(G.x + G.w / 2, G.horiz ? G.y - 90 : G.y - 80, G.horiz ? 96 : 70, 9, gt.hp / gt.max, gt.electric ? '#3fd0ff' : '#ffb02e'); }
  for (const id in g.wallHp) { const w = g.wallHp[id], q = SEC[id]; if (w.hp < w.max && secLive(q)) bar(q.x + q.w / 2, q.y - 64, Math.min(80, Math.max(q.w, q.h) * 0.6), 6, w.hp / w.max, g.wallLvl >= 2 ? '#7fc4ff' : '#c9d0d8'); }
  for (const s of g.structs) if ((s.kind === 'tower' || s.kind === 'post') && !s.broken && s.hp < s.max) bar(s.x, s.y - (HEADS[s.type] ? 112 : 150), 60, 6, s.hp / s.max, '#ffb02e');
  for (const s of g.structs) if (s.kind === 'bhq' && !s.broken) bar(s.x, s.y - 175, 100, 9, s.hp / s.max, s.hp / s.max > 0.35 ? '#5bea4a' : '#ff4a3a');
  if (!fly) bar(HQ.x, VEHS.hq_body && !R ? HQ.y - 34 - 162 * hqScale() : HQ.y - 190 - (R ? shelterCount() * 4 : shelterCount() * 30), 110, 10, g.hq.hp / g.hq.max, g.hq.hp / g.hq.max > 0.35 ? '#5bea4a' : '#ff4a3a');
  for (const s of g.structs) if (s.ob && !s.broken && !s.carried && !(obOf(s.ob) || {}).on) { ctx.font = '26px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = Math.sin(g.time * 6) > 0 ? '#ff4a3a' : '#ffd24a'; ctx.fillText('⚡', s.x, s.y - 160); }
  for (const o of g.obs) { ctx.font = '900 24px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; const st = '★'.repeat(o.lvl) + '☆'.repeat(3 - o.lvl); ctx.strokeText(st, o.x0 + 70, o.y0 - 58); ctx.fillStyle = '#ffd24a'; ctx.fillText(st, o.x0 + 70, o.y0 - 58); }
  for (const p of pads) drawPadLabel(p);
  if (R) uprightText(0);
  ctx.restore();
  drawNight(ox, oy, cs); drawWeather(); drawKingBar();
  return pads;
}
function drawFog(vx, vy, vw, vh) {
  for (const a of fogAreas()) {
    const x0 = Math.max(a.x0, vx - 60), x1 = Math.min(a.x1, vx + vw + 60), y0 = Math.max(a.y0, vy - 60), y1 = Math.min(a.y1, vy + vh + 60);
    if (x0 >= x1 || y0 >= y1) continue;
    ctx.fillStyle = 'rgba(28,36,44,0.82)'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // soft cloud edge along the border with open ground
    ctx.fillStyle = 'rgba(60,70,82,0.5)';
    const edge = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay); for (let t = 0; t < L; t += 70) { const x = ax + (bx - ax) * t / L, y = ay + (by - ay) * t / L; if (x < vx - 80 || x > vx + vw + 80 || y < vy - 80 || y > vy + vh + 80 || !openAt(x + (by === ay ? 0 : x < (a.x0 + a.x1) / 2 ? -40 : 40), y + (by === ay ? (y < (a.y0 + a.y1) / 2 ? -40 : 40) : 0))) continue; const r = 46 + 14 * Math.sin(t * 0.37 + g.time * 0.8); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); } };
    edge(a.x0, a.y0, a.x1, a.y0); edge(a.x0, a.y1, a.x1, a.y1); edge(a.x0, a.y0, a.x0, a.y1); edge(a.x1, a.y0, a.x1, a.y1);
    const cx = clamp((a.x0 + a.x1) / 2, x0 + 160, x1 - 160), cy = clamp((a.y0 + a.y1) / 2, y0 + 80, y1 - 60);
    if (x1 - x0 > 320 && y1 - y0 > 160) { ctx.textAlign = 'center'; ctx.font = '900 30px system-ui'; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillText('🔒 ' + a.name, cx, cy); ctx.font = '700 20px system-ui'; ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillText(areaHint(a), cx, cy + 32); }
  }
}
// ---------- mini map: the whole map in the corner; tap it for a big map (and while 🚁 or 🚙 is aiming, tap the big map to send it there) ----------
const miniBox = () => ({ x: 12, y: 76, w: 108, h: 108 });
const bigBox = () => { const s = Math.min(W - 24, H - 260); return { x: (W - s) / 2, y: 110, w: s, h: s }; };
function drawMapIn(B, big) {
  const sx = B.w / (MX1 - MX0), sy = B.h / (MY1 - MY0), X = x => B.x + (x - MX0) * sx, Y = y => B.y + (y - MY0) * sy;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, B.x - 4, B.y - 4, B.w + 8, B.h + 8, 10); ctx.fill();
  ctx.beginPath(); ctx.rect(B.x, B.y, B.w, B.h); ctx.clip();
  ctx.fillStyle = theme().grass; ctx.fillRect(B.x, B.y, B.w, B.h);
  for (const a of fogAreas()) { ctx.fillStyle = 'rgba(40,46,56,0.85)'; ctx.fillRect(X(a.x0), Y(Math.max(MY0, a.y0)), (a.x1 - a.x0) * sx, (Math.min(MY1, a.y1) - Math.max(MY0, a.y0)) * sy); }
  ctx.strokeStyle = '#b58a52'; ctx.lineWidth = big ? 4 : 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const e of EDGES) if (!e.opt || g.edgeOn.has(e.i)) { ctx.beginPath(); e.pts.forEach(([x, y], i) => i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))); ctx.stroke(); }
  for (const f of g.infect) { ctx.fillStyle = 'rgba(170,70,230,0.45)'; ctx.beginPath(); ctx.ellipse(X(f.x), Y(f.y), f.r * sx, f.r / 1.4 * sy, 0, 0, 6.283); ctx.fill(); }
  const box = (b, col) => { ctx.fillStyle = col; ctx.fillRect(X(b.x0), Y(b.y0), Math.max(2, (b.x1 - b.x0) * sx), Math.max(2, (b.y1 - b.y0) * sy)); };
  for (const o of links()) for (const r of o.link.rects) box(r, 'rgba(160,170,185,0.9)');
  box(C, '#c9ccd2');
  for (const o of g.obs) box(o, o.home ? '#ffd24a' : '#6fb4ff');
  for (const q of SITES) if (!baseOf(q.area) && g.areas.has(q.area.id)) { ctx.strokeStyle = '#7dff6a'; ctx.lineWidth = 1.5; ctx.strokeRect(X(q.x - BASE_W / 2), Y(q.y - BASE_H / 2), BASE_W * sx, BASE_H * sy); }
  ctx.fillStyle = '#ff4a3a'; for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest') ctx.fillRect(X(z.x) - 1, Y(z.y) - 1, big ? 3 : 2, big ? 3 : 2);
  for (const c of g.crates || []) { ctx.fillStyle = '#ff9a2e'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1; const q = big ? 9 : 5; ctx.fillRect(X(c.x) - q / 2, Y(c.y) - q / 2, q, q); ctx.strokeRect(X(c.x) - q / 2, Y(c.y) - q / 2, q, q); }
  for (const f of g.folk || []) if (f.st === 'wait') { ctx.fillStyle = '#5bea4a'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), (big ? 9 : 5) + Math.sin(g.time * 5), 0, 6.283); ctx.fill(); ctx.stroke(); }
  for (const n of nests()) { if (g.op && g.op.tgt === n) { ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(X(n.x), Y(n.y), (big ? 14 : 7) + Math.sin(g.time * 5) * 1.5, 0, 6.283); ctx.stroke(); } ctx.fillStyle = '#c46bff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(n.x), Y(n.y), big ? 7 : 4, 0, 6.283); ctx.fill(); ctx.stroke(); }
  const dot = (x, y, col, r) => { ctx.fillStyle = col; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(x), Y(y), r, 0, 6.283); ctx.fill(); ctx.stroke(); };
  for (const c of g.bcars || []) if (c.st !== 'wreck') dot(c.x, c.y, '#c9b46a', big ? 4 : 2.5);
  { const R = g.carAim ? g.carPlan : g.car && g.car.st !== 'wreck' && g.car.route; if (R && R.length) { ctx.strokeStyle = g.carAim ? '#ffd24a' : 'rgba(125,255,106,0.8)'; ctx.lineWidth = big ? 2.5 : 1.5; ctx.beginPath(); R.forEach((q, i) => i ? ctx.lineTo(X(q[0]), Y(q[1])) : ctx.moveTo(X(q[0]), Y(q[1]))); if ((g.carAim ? g.carMode : g.car.rmode) === 'loop' && R.length > 2) ctx.closePath(); ctx.stroke(); for (const q of R) dot(q[0], q[1], g.carAim ? '#ffd24a' : '#7dff6a', big ? 4 : 2); } }
  if (g.car && g.car.st !== 'wreck') dot(g.car.x, g.car.y, '#e8d27a', big ? 5 : 3);
  for (const h of g.wing || []) if (h.st !== 'away') dot(h.x, h.y, '#ffb02e', big ? 5 : 3);
  if (g.heli && g.heli.st !== 'pad') dot(g.heli.x, g.heli.y, '#ffb02e', big ? 5 : 3);
  if (!g.hero.dead) dot(g.hero.x, g.hero.y, '#7dff6a', big ? 6 : 3.5);
  // what the screen shows right now
  const cs = window.R3D && R3D.ok ? R3D.cos : 1; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5; ctx.strokeRect(X(g.cam.x), Y(g.cam.y), W / ZOOM * sx, H / (ZOOM * cs) * sy);
  ctx.restore();
  if (big) {
    ctx.save(); ctx.textAlign = 'center'; ctx.font = '900 18px system-ui'; ctx.lineWidth = 5; ctx.strokeStyle = '#000';
    const t = g.nestAim ? '☣ Tap a nest to attack it' : g.heliAim ? '🚁 Tap the map to send the gunship' : g.carAim ? '🚙 Tap checkpoints · close the map, then ✔ GO' : 'Tap anywhere to close';
    ctx.strokeText(t, W / 2, B.y + B.h + 30); ctx.fillStyle = '#ffd24a'; ctx.fillText(t, W / 2, B.y + B.h + 30);
    ctx.font = '700 13px system-ui'; const k = '🟩 you  ⬜ main  🟨 home  🟦 forward  🟣 nest  🟧 supplies  🔴 zombies'; ctx.lineWidth = 4; ctx.strokeText(k, W / 2, B.y - 12); ctx.fillStyle = '#fff'; ctx.fillText(k, W / 2, B.y - 12);
    ctx.restore();
  }
}
function drawMiniMap() {
  if (g.pick) return;
  if (g.bigMap) { ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H); ctx.restore(); drawMapIn(bigBox(), true); return; }
  drawMapIn(miniBox(), false);
}
// a tap on the big map: send the gunship or car there, or close it
function mapTap(p) {
  const B = bigBox();
  if (g.nestAim) {
    const lead = g.nestAim, wx = MX0 + (p.x - B.x) / B.w * (MX1 - MX0), wy = MY0 + (p.y - B.y) / B.h * (MY1 - MY0); g.nestAim = null; g.bigMap = false;
    const n = nearestNest({ x: wx, y: wy }); if (n && p.y > B.y - 10 && p.y < B.y + B.h + 10 && Math.hypot(n.x - wx, n.y - wy) < 700) startOp('nest', n, lead); else sfx('pay'); return;
  }
  if (g.bigMap && (g.heliAim || g.carAim) && p.x > B.x && p.x < B.x + B.w && p.y > B.y && p.y < B.y + B.h) {
    const wx = MX0 + (p.x - B.x) / B.w * (MX1 - MX0), wy = MY0 + (p.y - B.y) / B.h * (MY1 - MY0), cs = window.R3D && R3D.ok ? R3D.cos : 1;
    const sp = { x: (wx - g.cam.x) * ZOOM, y: (wy - g.cam.y) * ZOOM * cs };
    if (g.heliAim) heliTap(sp); else { carTap(sp, [clamp(wx, MX0 + 60, MX1 - 60), clamp(wy, MY0 + 80, MY1 - 60)]); return; }
  }
  g.bigMap = false; sfx('pay');
}
// keep an edge marker clear of the mini map, the coin counter and the button column
function hudClear(x, y) {
  if (x < 262 && y < 160) y = x < 150 ? 212 : 160;
  if (x < 150 && y < 212) y = 212;
  if (x > W - 100 && y < 154) y = 154;
  if (x > W - 104 && y > H - 440 && y < H - 110) x = W - 104;
  return [x, y];
}
// ---------- supplies: the squad uses some every wave. They come from air drops, ruins and the Hydro Farm ----------
const SUP_MAX = 100, sup = () => g.sup == null ? 30 : g.sup;
const hungry = () => !!g.squadLvl && sup() <= 0;
const supUse = () => Math.ceil(g.soldiers.filter(isMain).length / 2) + (g.lt ? 1 : 0) + (stoneOf() ? 1 : 0) + Object.keys(g.units || {}).length;
const farmSup = () => 5 * roomLvl('farm');
function addSup(v, x, y) { g.sup = Math.min(SUP_MAX, sup() + v); g.texts.push({ x, y: y - 60, text: '+' + v + ' 📦', t: 0 }); sfx('build'); }
const crateOk = (x, y) => x > MX0 + 100 && x < MX1 - 100 && y > MY0 + 200 && y < MY1 - 160 && openAt(x, y) && !fogged(x, y) && !nearBases(x, y, 90) && !(x > C.x0 - 110 && x < C.x1 + 110 && y > C.y0 - 110 && y < C.y1 + 220) && !nests().some(n => Math.hypot(n.x - x, n.y - y) < 260);
function addCrate(o) { (g.crates = g.crates || []).push(Object.assign({ t: 0, find: 0 }, o)); }
function supplyDrop() {
  if ((g.crates || []).filter(c => !c.ruin).length >= 4) return;
  for (let i = 0; i < 80; i++) { const a = rand(0, 6.283), d = rand(480, g.openW ? 1100 : 800), x = HQ.x + Math.cos(a) * d, y = HQ.y + Math.sin(a) * d; if (!crateOk(x, y)) continue; addCrate({ x, y, v: 14 }); g.beats = g.beats || {}; g.beats.drop = g.beats.drop || 1; return; }
}
function addRuins(a, n) { for (let i = 0; i < 200 && n > 0; i++) { const x = rand(a.x0 + 150, a.x1 - 150), y = rand(Math.max(MY0, a.y0) + 200, Math.min(MY1, a.y1) - 200); if (!crateOk(x, y) || distToPath(x, y) < 90 || (g.crates || []).some(c => Math.hypot(c.x - x, c.y - y) < 400)) continue; addCrate({ x, y, v: 20, ruin: true }); n--; } }
function supplyTurn() {
  if (!g.squadLvl) return;
  g.sup = clamp(sup() - supUse() + farmSup(), 0, SUP_MAX);
  if (g.sup <= 0) g.banner.sub = '📦 OUT OF SUPPLIES: YOUR SQUAD IS WEAKER';
  if (g.wave >= 2 && (roomLvl('radar') >= 2 || Math.random() < 0.7)) supplyDrop();
  if (roomLvl('hangar') >= 3) supplyDrop();
}
function updateCrates(dt) {
  if (!g.crates) g.crates = [];
  const who = [g.hero.dead ? null : g.hero, g.lt && g.lt.hp > 0 ? g.lt : null].filter(Boolean);
  for (const c of g.crates) {
    c.t += dt; if (!c.ruin && c.t < 2.5) continue;
    const near = who.some(u => Math.hypot(u.x - c.x, u.y - c.y) < (c.ruin ? 85 : 60));
    if (c.ruin) { c.find = near ? c.find + dt : Math.max(0, c.find - dt); if (c.find < 2.5) continue; } else if (!near) continue;
    c.got = true; addSup(c.v, c.x, c.y);
  }
  g.crates = g.crates.filter(c => !c.got);
}
// ---------- missions: attack a nest or fetch supplies. The LT leads with half the squad, or the player leads with all of it ----------
const inOp = s => !!g.op && !s.home.ob && g.op.team.includes(s.i);
const riding = s => !!g.op && !!g.op.ride && (s === g.lt ? g.op.lead === 'lt' : inOp(s));
const opLeader = () => g.op.lead === 'lt' ? g.lt : g.hero;
const fitMen = () => g.soldiers.filter(s => isMain(s) && s.hp > s.max * 0.4 && !card(s.i).post);
function startOp(kind, tgt, lead, auto) {
  if (!tgt || g.op) return false;
  if (lead === 'lt' && !(ltOn() && g.lt.hp > 0)) { sfx('deny'); return false; }
  const men = fitMen().sort((a, b) => ROLES[card(b.i).role].dmg - ROLES[card(a.i).role].dmg || a.i - b.i);
  let team = lead === 'me' ? men : men.filter((s, k) => k % 2 === 0).slice(0, kind === 'supply' ? 2 : 7);
  if (g.stoneGo && kind === 'nest') team = team.concat(g.soldiers.filter(s => s.i === STONE_ID && s.hp > 0));
  if (!team.length) { sfx('deny'); return false; }
  g.op = { kind, tgt, lead, auto: !!auto, team: team.map(s => s.i), t: 0, ride: false };
  for (const s of team) { s.job = null; s.rest = false; }
  const apc = g.units && g.units.apc;
  if (lead === 'lt') { g.lt.job = null; g.lt.def = null; g.lt.st = 'walk';
    if (apc && apc.hp > apc.max * 0.4 && (apc.ord || 'auto') === 'auto') { g.op.ride = true; g.lt.x = g.lt.y = -99999; for (const s of team) s.x = s.y = -99999; } }
  g.banner = { text: kind === 'nest' ? '☣ NEST ATTACK' : '📦 SUPPLY RUN', t: 0, col: kind === 'nest' ? '#c46bff' : '#ffd24a', sub: lead === 'me' ? 'LEAD THE WAY' + (stoneOf() && !g.stoneGo ? ': STONE GUARDS THE BASE' : ': THE SQUAD FOLLOWS YOU') : 'THE LT TAKES ' + team.length + ' SOLDIERS' + (g.op.ride ? ' IN THE APC' : '') };
  sfx('wave'); return true;
}
function opUnload(x, y) { const o = g.op; if (!o || !o.ride) return; o.ride = false; g.lt.x = x + 30; g.lt.y = y + 20; g.soldiers.forEach((s, k) => { if (inOp(s)) { s.x = x + Math.cos(k * 2.4) * 55; s.y = y + Math.sin(k * 2.4) * 40; } }); }
function endOp(txt, bad) {
  const o = g.op; if (!o) return; const a = g.units && g.units.apc; if (o.ride) opUnload(a ? a.x : HQ.x, a ? a.y : HQ.y + 90);
  g.op = null; g.missT = 75; if (txt) { const L = o.lead === 'lt' && g.lt.hp > 0 ? g.lt : g.hero; g.texts.push({ x: L.x, y: L.y - 95, text: txt, t: 0 }); if (bad) sfx('deny'); }
}
const nearestNest = p => nests().sort((a, b) => dist(a, p) - dist(b, p))[0] || null;
const nearestCrate = p => (g.crates || []).filter(c => c.ruin || c.t > 2.5).sort((a, b) => dist(a, p) - dist(b, p))[0] || null;
function updateOp(dt) {
  const o = g.op, L = g.lt; g.missT = Math.max(0, (g.missT || 0) - dt);
  if (!o) { ltPlan(dt); return; }
  o.t += dt; const alive = g.soldiers.filter(s => inOp(s) && s.hp > 0).length;
  if (o.kind === 'nest' ? o.tgt.hp <= 0 : o.tgt.got) { endOp(o.kind === 'nest' ? '☣ Nest down! Heading back' : '📦 Got it! Heading back'); return; }
  if (o.lead === 'lt' && L.hp <= 0) { endOp('🎖 LT is down: falling back', true); return; }
  if (!alive) { endOp('The attack failed: regroup', true); return; }
  if (o.lead === 'lt' && !o.ride && L.hp < ltMax() * 0.25) { endOp('🎖 Too many! Falling back', true); return; }
  if (o.auto && g.hq.hp < g.hq.max * 0.4) { endOp('🎖 The base needs us!', true); return; }
  if (o.lead === 'lt' && o.t > 150) endOp('🎖 Heading back');
}
function ltMove(L, dt) { const o = g.op, d = Math.hypot(o.tgt.x - L.x, o.tgt.y - L.y); L.st = 'walk'; if (d > (o.kind === 'nest' ? 170 : 30)) { const mv = walkTo(L, o.tgt.x, o.tgt.y + (o.kind === 'nest' ? 60 : 10), 190, dt, 14); if (mv != null) { L.walk += dt * 8; if (L.cd < 0) L.ang = mv; } } else L.st = 'idle'; }
// left to himself he fetches supplies when they run low, and hits the closest nest when the field is quiet
function ltPlan(dt) {
  if (g.missOwn || !ltOn() || g.lt.hp < ltMax() * 0.6 || g.night || squadOrd() !== 'auto' || (g.planT = (g.planT || 0) - dt) > 0) return; g.planT = 3;
  const hs = hotSpot(), men = fitMen(); if ((hs && hs.n >= 5) || g.hq.hp < g.hq.max * 0.6 || men.length < 3 || (g.orders || []).length) return;
  const c = nearestCrate(HQ); if (c && sup() < Math.max(20, supUse() * 2) && dist(c, HQ) < 1700) { startOp('supply', c, 'lt', true); return; }
  const n = nearestNest(HQ); if (n && !g.missT && men.length >= 5 && sup() > supUse() && g.toSpawn === 0) startOp('nest', n, 'lt', true);
}
// ---------- military gear: unlocked by HQ stars. The LT runs it; tap a vehicle to give it your own orders ----------
const UNITS = {
  apc: { ic: '🚐', name: 'APC', room: 'garage', lv: 2, w: 130, hp: 600, sp: 300, range: 280, rate: 0.14, dmg: 2.5, mv: 'move', txt: 'CARRIES THE LT AND HIS TEAM ON MISSIONS' },
  tank: { ic: '🛡', name: 'Tank', room: 'garage', lv: 3, w: 150, hp: 1100, sp: 150, range: 430, rate: 1.7, dmg: 24, splash: 105, mv: 'move', txt: 'BREAKS HORDES AND NESTS' },
  art: { ic: '💥', name: 'Artillery', room: 'armory', lv: 1, w: 150, hp: 400, sp: 0, range: 1800, rate: 5.5, dmg: 28, splash: 130, txt: 'SHELLS THE THICKEST CROWD FROM FAR AWAY' },
  mech: { ic: '🤖', name: 'Mech', room: 'armory', lv: 3, w: 170, hp: 1700, sp: 130, range: 340, rate: 0.13, dmg: 5, mv: 'walk', txt: 'HOLDS THE LINE AGAINST THE BIG HORDES' },
  drone: { ic: '🛸', name: 'Drone', room: 'hangar', lv: 2, w: 90, hp: 250, sp: 280, range: 280, rate: 0.28, dmg: 3, mv: 'hover', fly: true, txt: 'FLIES WITH YOU, OR WITH THE LT ON MISSIONS' },
};
const spin = (a, b) => { let d = (b - a) % 6.28319; if (d > 3.14159) d -= 6.28319; if (d < -3.14159) d += 6.28319; return d; };   // shortest signed turn from a to b
const UOFF = { apc: [-120, 70], tank: [110, 90], art: [0, 0], mech: [-10, 150], drone: [60, -30] };   // places around you, so they don't stack up
const MUZZLE = { apc: [32, 54], tank: [90, 42], art: [66, 78], mech: [58, 70], drone: [22, 68] };   // how far out and up the shots leave
const UORD = { auto: { ic: '🎖', name: 'LT decides', txt: 'Goes where it is needed' }, follow: { ic: '🏃', name: 'Follow me', txt: 'Stays with you' }, guard: { ic: '📍', name: 'Guard here', txt: 'Holds the spot you are at' }, home: { ic: '🏠', name: 'Go home', txt: 'Parks and gets repaired' } };
const uKeys = ['apc', 'tank', 'art', 'mech', 'drone'], uHome = k => ({ x: HQ.x + (uKeys.indexOf(k) - 2) * 150, y: C.y1 + 130 });
function setUnitOrder(k, ord) { const u = g.units[k]; if (!u) return; u.ord = ord; if (ord === 'guard') { u.gx = g.hero.x + UOFF[k][0] * 0.4; u.gy = g.hero.y + 40; } if (k === 'apc' && ord !== 'auto' && g.op && g.op.ride) opUnload(u.x, u.y); g.texts.push({ x: u.x, y: u.y - 110, text: UORD[ord].ic + ' ' + UORD[ord].name, t: 0 }); sfx('pay'); }
function updateUnits(dt) {
  const U = g.units || (g.units = {}); if ((g.hsT = (g.hsT || 0) - dt) <= 0) { g.hsT = 0.7; g.hs = hotSpot(); }
  const pow = (1 + 0.14 * g.wave) * (1 + 0.15 * perk('fire'));
  for (const k of uKeys) {
    const D = UNITS[k]; let u = U[k];
    if (!u) { if (roomLvl(D.room) < D.lv) continue; const h = uHome(k); u = U[k] = { k, x: h.x, y: h.y, hp: D.hp, max: D.hp, ang: -1.2, cd: 1, fire: 9, ord: 'auto', va: -1.2, gang: -1.2, walk: 0 }; g.fx.push({ k: 'pillar', x: h.x, y: h.y, t: 0, life: 1.1 }); g.banner = { text: D.ic + ' ' + D.name.toUpperCase() + ' READY', t: 0, col: '#7dff6a', sub: D.txt }; }
    if (u.hp <= 0) { if ((u.rt -= dt) <= 0) { const h = uHome(k); Object.assign(u, { hp: u.max, x: h.x, y: h.y }); } continue; }
    u.fire += dt; u.moving = false; if (u.va == null) u.va = u.gang = -1.2; if (u.aimT > 0) u.aimT -= dt;
    { const turn = (from, to, sp) => { const d = spin(from, to); return from + clamp(d, -sp * dt, sp * dt); }; u.va = turn(u.va, D.sp ? u.ang : -1.2, D.fly ? 9 : k === 'mech' ? 5 : 3.4); u.gang = turn(u.gang, u.aimT > 0 ? u.aim : u.va, k === 'art' ? 1.6 : 5); }
    const H = uHome(k), hero = g.hero, op = g.op, ride = k === 'apc' && op && op.ride;
    let tx = H.x, ty = H.y, near = 24;
    if (ride) { tx = op.tgt.x; ty = op.tgt.y + 40; near = op.kind === 'nest' ? 230 : 70; if (Math.hypot(tx - u.x, ty - u.y) < near + 20) opUnload(u.x, u.y); }
    else if (u.ord === 'follow') { tx = hero.x + UOFF[k][0]; ty = hero.y + UOFF[k][1]; near = 50; }
    else if (u.ord === 'guard') { tx = u.gx; ty = u.gy; }
    else if (u.ord === 'auto' && u.hp > u.max * 0.3 && !u.fix) {
      if (op && op.kind === 'nest' && k === 'tank') { tx = op.tgt.x; ty = op.tgt.y + 90; near = 330; }
      else if (op && k === 'drone' && !op.ride) { const q = opLeader(); tx = q.x + 50; ty = q.y - 30; near = 40; }
      else if (op && k === 'apc' && op.lead === 'lt') { tx = u.x; ty = u.y; }
      else if (k === 'drone') { tx = hero.x + 60; ty = hero.y - 30; near = 50; }
      else if (g.hs && !D.fly) { tx = g.hs.x + UOFF[k][0]; ty = g.hs.y + UOFF[k][1] * 0.5; near = D.range * 0.7; }
    }
    if (D.sp) { u.fix = u.ord === 'auto' && (u.fix ? u.hp < u.max * 0.8 : u.hp < u.max * 0.3); }
    const d = Math.hypot(tx - u.x, ty - u.y);
    if (D.sp && d > near) { let mv; if (D.fly) { const q = Math.min(1, D.sp * dt / d); u.x += (tx - u.x) * q; u.y += (ty - u.y) * q; mv = Math.atan2(ty - u.y, tx - u.x); } else mv = walkTo(u, tx, ty, D.sp, dt, 24); if (mv != null) { u.ang = mv; u.moving = true; u.walk = (u.walk || 0) + dt * 6.5; if (!D.fly && k !== 'mech' && Math.random() < dt * 9) g.fx.push({ k: 'dust', x: u.x - Math.cos(mv) * 50 + rand(-14, 14), y: u.y - Math.sin(mv) * 34 + rand(-6, 10), t: 0, life: 0.6 }); } }
    if (!D.sp) { u.x = H.x; u.y = H.y; }
    if (!D.fly) {   // keep apart, and flatten the trees and bushes they drive over
      for (const j of uKeys) { const v = U[j]; if (j === k || !v || v.hp <= 0 || UNITS[j].fly) continue; const ex = u.x - v.x, ey = (u.y - v.y) * 1.25, e = Math.hypot(ex, ey) || 1; if (e < 112 && D.sp) { const q = Math.min(112 - e, 130 * dt); u.x += ex / e * q; u.y += ey / e * q; collideWalls(u, 24, false); } }
      if ((u.trT = (u.trT || 0) - dt) <= 0) { u.trT = 0.25; const n = scenery.length; scenery = scenery.filter(t => !(Math.abs(t.x - u.x) < 62 && t.y > u.y - 40 && t.y < u.y + 66)); if (scenery.length !== n) { sceneryVer++; g.fx.push({ k: 'dust', x: u.x, y: u.y, t: 0, life: 0.8 }); } }
    }
    if (!D.fly) for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && Math.abs(z.x - u.x) < 44 + z.r && Math.abs(z.y - u.y) < 36 + z.r) { u.hp -= (z.dmg || 8) * 0.5 * dt; if (u.moving && z.type !== 'boss' && z.type !== 'brute') hurtZombie(z, 25 * dt, u); }
    u.hp = Math.min(u.max, u.hp + (Math.hypot(H.x - u.x, H.y - u.y) < 60 ? u.max * 0.05 : 2) * dt);
    if (u.hp <= 0) { if (ride) opUnload(u.x, u.y); u.hp = 0; u.rt = 40; boom(u.x, u.y, 130); sfx('boom'); g.texts.push({ x: u.x, y: u.y - 80, text: D.ic + ' ' + D.name + ' down! Back in 40s', t: 0 }); continue; }
    if ((u.cd -= dt) > 0 || (k === 'art' && u.ord === 'home')) continue;
    const z = k === 'art' ? (op && op.kind === 'nest' && dist(op.tgt, u) < D.range ? op.tgt : crowd(u, D.range)) : nearestZombie(u, D.range);
    if (!z) { u.cd = 0.25; continue; }
    u.aim = Math.atan2(z.y - u.y, z.x - u.x); u.aimT = 1.6; if (D.fly || (k === 'mech' && !u.moving)) u.ang = u.aim;
    if (Math.abs(spin(u.gang, u.aim)) > 0.35) { u.cd = 0.05; continue; }   // wait for the turret to come round
    u.cd = D.rate; u.fire = 0;
    const dmg = D.dmg * pow, [reach, up] = MUZZLE[k], mx = u.x + Math.cos(u.gang) * reach, my = u.y + Math.sin(u.gang) * reach * 0.8;
    if (D.splash) g.fx.push({ k: 'mflash', x: mx, y: my - up, a: Math.atan2(Math.sin(u.gang) * 0.8 - (k === 'art' ? 0.6 : 0), Math.cos(u.gang)), f: Math.floor(rand(0, 6)), sz: 110, t: 0, life: 0.09 });
    if (D.splash) { const far = Math.hypot(z.x - u.x, z.y - u.y); g.missiles.push({ lob: true, x: mx, y: my - up, gy: my, x0: mx, y0: my - up * 0.6, tx: z.x, ty: z.y, t: 0, dur: k === 'art' ? 0.9 + far / 1400 : 0.12 + far / 1600, hgt: k === 'art' ? 200 + far * 0.25 : 18, splash: D.splash, dmg, trail: 0 }); sfx('missile'); }
    else shoot(null, mx, my - up, z, dmg, k === 'mech' ? '#8fe0ff' : '#ffe08a');
  }
}
// EMP: freezes every zombie around the busiest spot for a few seconds
const EMP_CD = 60;
function empFire() {
  if (roomLvl('armory') < 2 || (g.empT || 0) > 0) { sfx('deny'); return false; }
  const h = hotSpot() || g.hero; g.empT = EMP_CD; g.emp = { x: h.x, y: h.y, t: 0 };
  for (const z of g.zombies) if (z.hp > 0 && z.type !== 'nest' && Math.hypot(z.x - h.x, z.y - h.y) < 520) { z.stun = z.giant ? 1.5 : 4.5; hurtZombie(z, 6 + g.wave * 1.5); }
  g.banner = { text: '⚡ EMP ⚡', t: 0, col: '#7fe8ff', sub: 'THE HORDE IS FROZEN' }; sfx('boom'); g.shake = 0.3; return true;
}
function updateGear(dt) {
  updateCrates(dt); updateOp(dt); updateUnits(dt);
  g.empT = Math.max(0, (g.empT || 0) - dt); if (g.emp && (g.emp.t += dt) > 0.9) g.emp = null;
  if (!g.missOwn && ltOn() && !g.empT && roomLvl('armory') >= 2 && g.hs && g.hs.n >= 18) empFire();
  // radar: work out where the next wave comes in before it starts
  if (roomOn('radar') && !g.inWave && g.wave && !g.nextHot) g.nextHot = shuffle(g.ents.slice());
}
// 2D view: vehicles, crates and ruins take their place among everything else, front to back
function gearItems(items) {
  for (const c of g.crates || []) items.push({ y: c.y, d: () => { if (c.ruin) drawRubble(c.x - 60, c.y - 30, 120, 34); const h = c.ruin || c.t >= 2.5 ? 0 : (1 - c.t / 2.5) * 420; ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(c.x + 4, c.y + 5, 28, 14, 0, 0, 6.283); ctx.fill(); vehFrame('crate_body', 0, c.x, c.y - h); if (h) vehFrame('chute_body', 0, c.x, c.y - h); } });
  for (const k of uKeys) { const u = (g.units || {})[k]; if (u && u.hp > 0) items.push({ y: u.y + (UNITS[k].fly ? 90 : 10), d: () => drawVeh(k, u.x, u.y, u.va == null ? -1.2 : u.va, { gun: u.gang, kick: Math.max(0, 1 - u.fire / 0.18), moving: u.moving, walk: u.walk, alt: UNITS[k].fly ? 60 + Math.sin(g.time * 3) * 5 : 0 }) }); }
  for (const c of [g.car, ...(g.bcars || []).filter(c => g.obs.includes(c.o))]) if (c) items.push({ y: c.y + 8, d: () => drawCarBody(c) });
}
const UTOP = { apc: 106, tank: 98, art: 120, mech: 142, drone: 114 };
function drawGear(cs) {
  for (const c of g.crates || []) upright(c.y, cs, () => {
    if (c.ruin && c.find > 0) bar(c.x, c.y - 74, 60, 7, c.find / 2.5, '#ffd24a'); if (!c.ruin && c.t < 2.5) return;
    ctx.font = '900 15px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; const t = (c.ruin ? '🔍 ' : '📦 ') + c.v, y = c.y - 54 - Math.sin(g.time * 3) * 3; ctx.strokeText(t, c.x, y); ctx.fillStyle = '#ffd24a'; ctx.fillText(t, c.x, y);
  });
  for (const k of uKeys) { const u = (g.units || {})[k]; if (!u || u.hp <= 0) continue;
    upright(u.y, cs, () => {
      const top = u.y - UTOP[k]; if (u.hp < u.max * 0.98) bar(u.x, top, 56, 6, u.hp / u.max, '#5bea4a');
      const lab = k === 'apc' && g.op && g.op.ride ? '🎖 +' + g.op.team.length : (u.ord || 'auto') !== 'auto' ? UORD[u.ord].ic : ''; if (lab) { ctx.font = '900 14px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(lab, u.x, top - 10); ctx.fillStyle = '#ffd24a'; ctx.fillText(lab, u.x, top - 10); }
    }); }
  if (g.emp) upright(g.emp.y, cs, () => drawArt('sp_emp_blast', g.emp.x, g.emp.y + 90, 900, { anim: 'play', frame: Math.floor(g.emp.t * 14), alpha: 0.85 }));
}
// ---------- mission panel: tap the ☣ counter ----------
const missPill = i => ({ x: 188, y: 92 + i * 38, w: 112, h: 32 });
function missRows() {
  const op = g.op, lt = ltOn() && g.lt.hp > 0, men = fitMen().length, R = [];
  if (op) R.push({ id: 'back', t: '↩ Call them back', s: (op.kind === 'nest' ? 'Nest attack' : 'Supply run') + (op.lead === 'lt' ? ' led by the LT' : ' led by you'), on: true });
  else {
    R.push({ id: 'nestLt', t: '☣ Attack a nest: LT leads', s: lt ? 'He takes half the squad, the rest hold the base' : 'Finish your first base first', on: lt && men >= 2 && nests().length > 0 });
    R.push({ id: 'nestMe', t: '☣ Attack a nest: I lead', s: stoneOf() && !g.stoneGo ? 'The squad comes with you, Stone guards the base' : 'The whole squad comes with you', on: men >= 1 && nests().length > 0 });
    R.push({ id: 'supLt', t: '📦 Supply run: LT leads', s: (g.crates || []).length ? 'Or walk to any 📦 yourself' : 'Nothing to pick up right now', on: lt && men >= 1 && !!nearestCrate(HQ) });
  }
  if (roomLvl('armory') >= 2) R.push({ id: 'emp', t: '⚡ Fire the EMP', s: g.empT > 0 ? 'Charging: ' + Math.ceil(g.empT) + 's' : 'Freezes the horde for 4 seconds', on: !(g.empT > 0) });
  R.push({ id: 'auto', t: g.missOwn ? '✋ You plan the missions' : '🎖 The LT plans missions himself', s: g.missOwn ? 'Tap to hand it to the LT' : 'Tap to plan everything yourself', on: true, tog: true });
  return R;
}
const missBtn = i => ({ x: W / 2, y: 268 + i * 82, w: W - 60, h: 72 });
function missTap(p) {
  const R = missRows(), i = R.findIndex((q, k) => inBox(p, missBtn(k))); if (i < 0) { g.missMenu = false; return; }
  const r = R[i]; if (!r.on) { sfx('deny'); return; }
  if (r.id === 'auto') { g.missOwn = !g.missOwn; sfx('pay'); return; }
  g.missMenu = false; sfx('pay');
  if (r.id === 'back') endOp('↩ Coming back'); else if (r.id === 'emp') empFire(); else if (r.id === 'supLt') startOp('supply', nearestCrate(HQ), 'lt');
  else { g.nestAim = r.id === 'nestLt' ? 'lt' : 'me'; g.bigMap = true; g.heliAim = g.carAim = false; }
}
function drawMissions() {
  if (!g.missMenu) return;
  ctx.save(); ctx.fillStyle = 'rgba(6,8,12,0.78)'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#c46bff'; ctx.font = '900 30px system-ui'; ctx.fillText('☣ ' + (g.nestKills || 0) + ' of ' + NEST_GOAL + ' nests destroyed', W / 2, 120);
  ctx.fillStyle = '#fff'; ctx.font = '700 16px system-ui'; ctx.fillText('Destroy them all, then kill the Mutant King to win', W / 2, 152);
  const use = supUse() - farmSup(); ctx.fillStyle = hungry() ? '#ff8a80' : '#ffd24a'; ctx.font = '800 17px system-ui'; ctx.fillText(!g.squadLvl ? '📦 Supplies matter once you have a squad' : hungry() ? '📦 No supplies: the squad fights weaker and can\'t heal' : '📦 ' + sup() + ' supplies · ' + (use > 0 ? 'you use ' + use + ' a wave' : 'the farm covers it'), W / 2, 192);
  missRows().forEach((r, i) => { const b = missBtn(i); ctx.globalAlpha = r.on ? 1 : 0.45; ctx.fillStyle = r.tog ? (g.missOwn ? '#3a4048' : '#1f5a34') : r.id === 'back' ? '#a04040' : r.id[0] === 'n' ? '#5b2a78' : r.id === 'emp' ? '#1f5a7a' : '#7a5a1a'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 16); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 21px system-ui'; ctx.fillText(r.t, b.x, b.y - 12); ctx.font = '600 15px system-ui'; ctx.fillStyle = '#e6e0ee'; ctx.fillText(r.s, b.x, b.y + 17); ctx.globalAlpha = 1; });
  ctx.fillStyle = '#ccc'; ctx.font = '700 15px system-ui'; ctx.fillText('Tap anywhere else to close', W / 2, missBtn(missRows().length).y - 14); ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function drawMissPills() {
  if (g.bigMap || (!g.openW && !g.squadLvl)) return;
  const L = []; if (g.openW) L.push(['☣ ' + (g.nestKills || 0) + '/' + NEST_GOAL, g.op ? '#7a3aa8' : 'rgba(70,30,95,0.88)', '#f0dcff']); if (g.squadLvl) L.push(['📦 ' + sup(), hungry() || sup() < supUse() ? 'rgba(160,40,30,0.92)' : 'rgba(10,14,20,0.6)', '#ffe680']); if (g.saved) L.push(['👥 ' + g.saved + ' saved', 'rgba(20,80,40,0.88)', '#c8ffd0']);
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '900 17px system-ui';
  L.forEach(([t, bg_, col], i) => { const b = missPill(i); ctx.fillStyle = bg_; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 16); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fillStyle = col; ctx.fillText(t, b.x, b.y + 1); });
  // radar: what is coming next
  if (roomOn('radar') && !g.inWave && g.wave && g.nextHot && basicsDone()) { const w = g.wave + 1, k = w < 4 ? 1 : 2, t = '📡 Next: ' + g.nextHot.slice(0, k).map(e => ENT_NAME[e]).join(' + ') + (isNightWave(w) ? fullMoon(w) ? ' · 🌕 full moon' : ' · 🌙 night' : '') + (w % 5 === 0 ? ' · 💀 boss' : ''); ctx.font = '800 16px system-ui'; const tw = ctx.measureText(t).width; ctx.fillStyle = 'rgba(10,30,20,0.82)'; rr(ctx, W / 2 - tw / 2 - 16, H - 74, tw + 32, 34, 17); ctx.fill(); ctx.fillStyle = '#9dffb0'; ctx.fillText(t, W / 2, H - 56); }
  ctx.restore();
}
// a tapped vehicle's orders
const unitBtn = i => squadBtn(i);
function unitHit(p) { const cs = window.R3D && R3D.ok ? R3D.cos : 1; if (g.carry || g.heliAim || g.carAim || g.ordAim || g.fortMenu) return null; return uKeys.find(k => { const u = (g.units || {})[k]; return u && u.hp > 0 && !(k === 'apc' && g.op && g.op.ride) && Math.hypot((u.x - g.cam.x) * ZOOM - p.x, (u.y - g.cam.y) * ZOOM * cs - (UNITS[k].fly ? 60 : 32) - p.y) < 48; }) || null; }
function unitTap(p) { const ks = Object.keys(UORD), i = ks.findIndex((k, n) => inBox(p, unitBtn(n))), u = g.unitMenu; g.unitMenu = null; if (i >= 0) setUnitOrder(u, ks[i]); }
function drawUnitMenu() {
  if (!g.unitMenu) return; const D = UNITS[g.unitMenu], u = g.units[g.unitMenu];
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 26px system-ui'; ctx.fillText(D.ic + ' ' + D.name + ' orders', W / 2, H * 0.5 - 84);
  Object.keys(UORD).forEach((k, i) => { const b = unitBtn(i), O = UORD[k], on = (u.ord || 'auto') === k; ctx.fillStyle = on ? '#2fbf4a' : '#2a3a4a'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 14); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 21px system-ui'; ctx.fillText(O.ic + ' ' + (g.unitMenu === 'art' && k === 'home' ? 'Hold fire' : O.name), b.x, b.y - 13); ctx.font = '600 13px system-ui'; ctx.fillStyle = '#dfe6ec'; ctx.fillText(g.unitMenu === 'art' ? (k === 'home' ? 'Stops shelling' : 'Shells the biggest crowd') : O.txt, b.x, b.y + 17); });
  ctx.fillStyle = '#ddd'; ctx.font = '700 14px system-ui'; ctx.fillText('Tap anywhere else to close', W / 2, H * 0.5 + 170); ctx.restore(); ctx.textBaseline = 'alphabetic';
}
// ---------- quick orders: tap the LT ----------
const squadKeys = Object.keys(ORDERS), squadBtn = i => ({ x: W / 2 + (i % 2 ? 122 : -122), y: H * 0.5 + Math.floor(i / 2) * 96, w: 232, h: 84 });
function ltHit(p) {
  const L = g.lt; if (!L || L.hp <= 0 || !g.squadLvl || g.carry || g.heliAim || g.carAim || g.ordAim || g.fortMenu) return false;
  const cs = window.R3D && R3D.ok ? R3D.cos : 1; return Math.hypot((L.x - g.cam.x) * ZOOM - p.x, (L.y - g.cam.y) * ZOOM * cs - 28 - p.y) < 46;
}
function squadTap(p) { const st = stoneBtn(); if (stoneOf() && inBox(p, st)) { g.stoneGo = !g.stoneGo; const s = stoneOf(); s.job = null; g.texts.push({ x: s.x, y: s.y - 105, text: g.stoneGo ? '★ Right behind you!' : '★ Nothing gets past me', t: 0 }); sfx('pay'); return; }
  const i = squadKeys.findIndex((k, n) => inBox(p, squadBtn(n))); g.squadMenu = false; if (i >= 0) setOrder(squadKeys[i]); }
const stoneBtn = () => ({ x: W / 2, y: H * 0.5 + 192, w: 476, h: 76 });
function orderBtn(b, k, big) {
  const on = squadOrd() === k, O = ORDERS[k]; ctx.fillStyle = on ? '#2fbf4a' : '#2a3a4a'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 14); ctx.fill(); ctx.strokeStyle = on ? '#c8ffbc' : 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
  if (big) { ctx.font = '900 21px system-ui'; ctx.fillText(O.ic + ' ' + O.name, b.x, b.y - 13); ctx.font = '600 13px system-ui'; ctx.fillStyle = '#dfe6ec'; const f = Math.min(1, (b.w - 16) / ctx.measureText(O.txt).width); ctx.save(); ctx.translate(b.x, b.y + 17); ctx.scale(f, f); ctx.fillText(O.txt, 0, 0); ctx.restore(); }
  else { ctx.font = '20px system-ui'; ctx.fillText(O.ic, b.x, b.y - 11); ctx.font = '800 13px system-ui'; ctx.fillText(O.name, b.x, b.y + 14); }
}
function drawSquadMenu() {
  if (!g.squadMenu) return;
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 26px system-ui'; ctx.fillText('🎖 LT, give the orders', W / 2, H * 0.5 - 84);
  squadKeys.forEach((k, i) => orderBtn(squadBtn(i), k, true));
  if (stoneOf()) { const b = stoneBtn(); ctx.fillStyle = g.stoneGo ? '#2a3a4a' : '#7a5a1a'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 14); ctx.fill(); ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#ffd24a'; ctx.font = '900 21px system-ui'; ctx.fillText(g.stoneGo ? '★ Stone goes with the squad' : '★ Stone guards the base 🛡', b.x, b.y - 13); ctx.fillStyle = '#efe6d0'; ctx.font = '600 14px system-ui'; ctx.fillText(g.stoneGo ? 'Tap to keep him home to protect the base' : 'Tap to send him out with the squad', b.x, b.y + 16); }
  ctx.fillStyle = '#ddd'; ctx.font = '700 14px system-ui'; ctx.fillText('Tap anywhere else to close', W / 2, H * 0.5 + (stoneOf() ? 254 : 170)); ctx.restore(); ctx.textBaseline = 'alphabetic';
}
function drawHUD(pads) {
  if (g.dig) { drawDigHUD(); return; }
  if (g.pick) { drawPickHUD(); return; }   // planning a route: nothing else over the map
  drawStrikeBtn();
  drawMissPills();
  drawRadio();
  drawMiniMap();
  // top-right: the big coin counter
  const b = 1 + g.bump * 1.6, n = Math.round(g.shown).toLocaleString('en-US');
  ctx.save(); ctx.translate(W - 16, 40); ctx.scale(b, b);
  ctx.font = '900 34px system-ui'; const tw = ctx.measureText(n).width, w = tw + 66;
  ctx.fillStyle = 'rgba(10,14,20,0.6)'; rr(ctx, -w, -24, w, 48, 24); ctx.fill();
  coinIcon(-w + 26, 0, 17);
  ctx.fillStyle = '#ffe680'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.lineWidth = 5; ctx.strokeStyle = '#3a2400';
  ctx.strokeText(n, -14, 2); ctx.fillText(n, -14, 2);
  ctx.restore();
  // top-left: wave + progress
  ctx.save(); ctx.textBaseline = 'middle';
  const wx = 76;
  ctx.fillStyle = 'rgba(10,14,20,0.6)'; rr(ctx, wx, 18, 150, 44, 22); ctx.fill();
  ctx.font = '900 18px system-ui'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
  ctx.fillText((g.region > 1 ? 'R' + g.region + ' · ' : '') + (g.wave ? 'WAVE ' + g.wave : 'GET READY'), wx + 16, 34);
  const f = g.waveTotal ? Math.min(1, g.waveKills / g.waveTotal) : 0;
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(ctx, wx + 16, 46, 118, 7, 3.5); ctx.fill();
  ctx.fillStyle = '#ff5a4a'; rr(ctx, wx + 16, 46, Math.max(0.1, 118 * f), 7, 3.5); ctx.fill();
  ctx.restore();
  drawClock();
  // banner
  if (g.banner && !g.fortMenu && !g.missMenu && !g.bigMap) {
    const t = g.banner.t, a = t < 0.2 ? t / 0.2 : t > 1.8 ? (2.2 - t) / 0.4 : 1, s = 1 + Math.max(0, 0.2 - t) * 2;
    ctx.save(); ctx.globalAlpha = clamp(a, 0, 1); ctx.translate(W / 2, H * 0.3); ctx.scale(s, s);
    ctx.font = '900 42px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fit = Math.min(1, (W - 30) / ctx.measureText(g.banner.text).width); ctx.scale(fit, fit);
    ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(g.banner.text, 0, 0);
    ctx.fillStyle = g.banner.col; ctx.fillText(g.banner.text, 0, 0);
    if (g.banner.sub) { ctx.font = '900 22px system-ui'; ctx.lineWidth = 6; const sf = Math.min(1, (W - 30) / fit / ctx.measureText(g.banner.sub).width); ctx.scale(sf, sf); ctx.strokeText(g.banner.sub, 0, 40); ctx.fillStyle = '#ffd24a'; ctx.fillText(g.banner.sub, 0, 40); }
    ctx.restore();
  }
  const nd = n => Math.hypot(n.x - g.hero.x, n.y - g.hero.y);
  if (!g.bigMap) for (const n of nests().sort((a, b) => nd(a) - nd(b)).slice(0, 2)) {
    const sx = (n.x - g.cam.x) * ZOOM, sy = (n.y - g.cam.y) * ZOOM;
    if (sx > 0 && sx < W && sy > 80 && sy < H - 40) continue;
    const cx = W / 2, cy = H / 2, a = Math.atan2(sy - cy, sx - cx), k = Math.min((W / 2 - 40) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 120) / Math.abs(Math.sin(a) || 1e-6));
    const [ax, ay] = hudClear(cx + Math.cos(a) * k, cy + Math.sin(a) * k);
    ctx.save(); ctx.translate(ax, ay); ctx.fillStyle = '#8a3aa8'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 17, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e8c8ff'; ctx.font = '20px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('☣', 0, 1); ctx.rotate(a); ctx.fillStyle = '#c46bff'; ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(19, -8); ctx.lineTo(19, 8); ctx.closePath(); ctx.fill(); ctx.restore();
  }
  drawFolkArrow();
  // incoming! red markers at the screen edge pointing at this wave's entrances
  if (g.wave && g.time - (g.hotT || -99) < 9 && !g.over && !g.bigMap) {
    for (const e of g.hot) {
      const [ex, ey] = NODES[e], sx = (clamp(ex, MX0, MX1) - g.cam.x) * ZOOM, sy = (clamp(ey, MY0, MY1) - g.cam.y) * ZOOM;
      const cx = W / 2, cy = H / 2, a = Math.atan2(sy - cy, sx - cx);
      const k = Math.min((W / 2 - 40) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 100) / Math.abs(Math.sin(a) || 1e-6));
      const [ax, ay] = hudClear(cx + Math.cos(a) * k, cy + Math.sin(a) * k), pulse = 1 + 0.15 * Math.sin(g.time * 10);
      ctx.save(); ctx.translate(ax, ay);
      ctx.save(); ctx.rotate(a); ctx.fillStyle = '#ff3b30'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(34 * pulse, 0); ctx.lineTo(14, -14); ctx.lineTo(14, 14); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      ctx.scale(pulse, pulse); ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(0, 0, 18, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '900 24px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', 0, 1);
      ctx.restore();
    }
  }
  // off-screen arrow to the build pad you can afford
  const p = pads.find(q => q.kind !== 'weapon') || pads[0];
  if (p && !g.hero.dead) {
    const sx = (p.x - g.cam.x) * ZOOM, sy = (p.y - g.cam.y) * ZOOM;
    if (sx < 0 || sx > W || sy < 80 || sy > H - 40) {
      const cx = W / 2, cy = H / 2, a = Math.atan2(sy - cy, sx - cx);
      const ex = clamp(cx + Math.cos(a) * 1000, 36, W - 36), ey = clamp(cy + Math.sin(a) * 1000, 110, H - 60);
      const k = Math.min((W / 2 - 36) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 80) / Math.abs(Math.sin(a) || 1e-6));
      const [ax, ay] = hudClear(clamp(cx + Math.cos(a) * k, 36, W - 36), clamp(cy + Math.sin(a) * k, 110, H - 60));
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
      ctx.fillStyle = g.coins >= p.cost - (g.paid[p.id] || 0) ? '#7dff6a' : 'rgba(255,255,255,0.85)'; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-12, -18); ctx.lineTo(-4, 0); ctx.lineTo(-12, 18); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore(); void ex; void ey;
    }
  }
  // first-time hint
  const task = basicsDone() ? mission() : null;
  if ((!basicsDone() || (task && !(roomOn('radar') && !g.inWave))) && !g.carry && !g.fortMenu && !g.carAim && !g.heliAim && !g.bigMap) {
    const msg = task ? task : g.built < 2 ? (g.coins >= 20 || g.built ? 'Walk onto the glowing pad to build' : 'Shoot zombies · grab the coins they drop')
      : !g.done.has('gateN') ? 'Goal: shut the north gate' : !g.squadLvl ? 'Goal: build the squad' : 'Goal: take back the HQ · ' + basicsLeft() + ' to go';
    ctx.font = '800 16px system-ui'; const tw1 = ctx.measureText(msg).width; if (tw1 > W - 60) ctx.font = '800 ' + Math.floor(16 * (W - 60) / tw1 * 10) / 10 + 'px system-ui'; const tw2 = ctx.measureText(msg).width;
    ctx.fillStyle = 'rgba(10,14,20,0.65)'; rr(ctx, W / 2 - tw2 / 2 - 16, H - 74, tw2 + 32, 34, 17); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(msg, W / 2, H - 56);
  }
  if (g.hero.dead) {
    ctx.font = '900 24px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 6; ctx.strokeStyle = '#000'; ctx.fillStyle = '#ff6b6b';
    const m = 'Back in ' + Math.ceil(g.hero.respawnT) + '…'; ctx.strokeText(m, W / 2, H * 0.42); ctx.fillText(m, W / 2, H * 0.42);
  }
  drawSquadMenu(); drawUnitMenu(); drawMissions();
  // floating joystick
  if (g.joy && g.joy.on) {
    circle(g.joy.sx, g.joy.sy, 52, 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0.4)', 3);
    const dx = g.joy.x - g.joy.sx, dy = g.joy.y - g.joy.sy, d = Math.hypot(dx, dy), k = d > 50 ? 50 / d : 1;
    circle(g.joy.sx + dx * k, g.joy.sy + dy * k, 24, 'rgba(255,255,255,0.55)');
  }
  ctx.textBaseline = 'alphabetic';
}
function render() {
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!g || !bg) return;
  if (state === 'shelter') { drawShelter(1 / 60); return; }
  if (state === 'perk') { drawPerks(); return; }
  const pads = drawWorld();
  if (state === 'fly') drawFlyText(); else if (state !== 'menu') drawHUD(pads);
}

// ---------- the shelter: a cutaway of the HQ, restore its ruined floors for bonuses ----------
const ROOMS = [   // top floor first
  { id: 'hangar', name: 'Hangar', cost: 450, perk: 'Unlocks gunship 🚁 · +25% fuel per ★', wall: ['#5a6470', '#343a42'], light: '#ffd24a' },
  { id: 'command', name: 'Command Room', cost: 400, perk: 'Unlocks forward bases · 1 per ★', wall: ['#3c5446', '#22332a'], light: '#7dff6a' },
  { id: 'work', name: 'Workshop', cost: 500, perk: 'Towers +20% damage per ★', wall: ['#4a4f5c', '#2c3038'], light: '#9fd8ff' },
  { id: 'bunk', name: 'Bunk Room', cost: 200, first: 80, perk: 'Soldiers +50% health per ★', wall: ['#a2766a', '#6e4a42'], light: '#ff9ec0' },
  { id: 'farm', name: 'Hydro Farm', cost: 300, perk: 'Coins every wave, ×★', wall: ['#3c4a58', '#222a33'], light: '#7fe8ff' },
  { id: 'kitchen', name: 'Kitchen', cost: 250, perk: 'HQ +150 max health per ★', wall: ['#b07a42', '#704a24'], light: '#ffc46a' },
  { id: 'garage', name: 'Motor Pool', cost: 350, perk: 'Unlocks patrol car 🚙 · +40% armour per ★', wall: ['#6a5a48', '#3e342a'], light: '#ffb02e' },
  { id: 'armory', name: 'Armory', cost: 400, perk: 'Squad +10% damage per ★ · heavy gear', wall: ['#5a4a4a', '#342a2a'], light: '#ff8a6a' },
  { id: 'radar', name: 'Radar Room', cost: 300, perk: 'Warns of the next wave', wall: ['#3a5058', '#202e34'], light: '#7fffd0' },
];
const shelterBtn = () => ({ x: W - 44, y: H - 262, r: 27 });
const roomOn = id => !!(g.shelter && g.shelter[id]);
const roomLvl = id => (g.shelter && g.shelter[id]) || 0;
const ROOM_MAX = 3;
const roomCost = r => !roomLvl(r.id) && r.first || Math.round(r.cost * [1, 2.5, 6][roomLvl(r.id)]);
const soldierMax = () => 40 * (1 + 0.5 * roomLvl('bunk'));
const shelterCount = () => ROOMS.filter(r => roomOn(r.id)).length;
// the command bunker: one tab per floor; the open floor shows its room, what it does now and what the next ★ adds
let shTab = 0;
const ROOM_IC = { hangar: '🚁', command: '📡', work: '🔧', bunk: '💤', farm: '🌱', kitchen: '🍲', garage: '🚙', armory: '🔫', radar: '🛰' };
const ROOM_INFO = {
  hangar: { d: 'Home of the gunship. Tap 🚁 in battle to fly it and strafe the horde from the air.', now: l => l ? 'Gunship ready · ' + Math.round(heliFuel()) + 's of fuel' : 'No gunship yet', next: l => l === 1 ? 'Unlocks the drone 🛸 · more fuel' : l ? 'Extra supply drop · more fuel' : 'Unlocks the gunship 🚁' },
  command: { d: 'The war room. Plans and supplies forward bases out in the open areas.', now: l => l ? l + ' forward base kit' + (l > 1 ? 's' : '') : 'No forward bases', next: l => (l + 1) + ' forward base kit' + (l ? 's' : '') },
  work: { d: 'Gunsmiths tune every tower and turret you own.', now: l => 'Towers +' + 20 * l + '% damage', next: l => 'Towers +' + 20 * (l + 1) + '% damage' },
  bunk: { d: 'Where the squad lives. Restore it to manage your soldiers.', now: l => 'Soldier health ' + Math.round(40 * (1 + 0.5 * l)), next: l => 'Soldier health ' + Math.round(40 * (1 + 0.5 * (l + 1))) },
  farm: { d: 'Grows food to trade. Pays out at the start of every wave.', now: l => l ? '+' + (20 + Math.max(2, g.wave) * 6) * l + ' coins, +' + 5 * l + ' 📦 a wave' : 'No harvest', next: l => '+' + (20 + Math.max(2, g.wave) * 6) * (l + 1) + ' coins, +' + 5 * (l + 1) + ' 📦 a wave' },
  kitchen: { d: 'Hot meals keep the HQ crew on their feet.', now: l => 'HQ max health +' + 150 * l, next: l => 'HQ max health +' + 150 * (l + 1) },
  garage: { d: 'Mechanics build and armour the patrol car. Tap 🚙 to plan its route.', now: l => l ? 'Patrol car · ' + Math.round(carMax()) + ' armour' : 'No patrol car yet', next: l => l === 2 ? 'Unlocks the tank 🛡' : l ? 'Unlocks the APC 🚐 · tougher car' : 'Unlocks the patrol car 🚙' },
  armory: { d: 'Better guns for the squad, and the heavy gear.', now: l => l ? 'Squad +' + 10 * l + '% damage' : 'Standard rifles', next: l => ['Artillery 💥 · squad +10%', 'EMP ⚡ · squad +20%', 'Mech 🤖 · squad +30%'][l] },
  radar: { d: 'Listens for the horde and for friendly planes.', now: l => ['No warning', 'Shows the next wave', 'A supply drop every wave', 'Longer breaks'][l], next: l => ['See where the next wave comes from', 'A supply drop every wave 📦', '8 more seconds between waves'][l] },
};
function shelterLayout() {
  const tabs = { y: 78, h: 76, w: (W - 20) / ROOMS.length }, sy = tabs.y + tabs.h + 10, btn = { x: W / 2, y: H - 172, w: W - 60, h: 62 };
  const cy = btn.y - btn.h / 2 - 12 - 210, sh = cy - 10 - sy;
  return { tabs, sy, sh, cy, btn, close: { x: W / 2, y: H - 52, w: 240, h: 56 } };
}
function openShelter() { if (state !== 'play') return; state = 'shelter'; shSquad = false; shPick = -1; g.joy = null; $('pauseBtn').style.display = 'none'; sfx('pay');
  // open on the most useful floor: one you can afford, else the first one not built
  if (!roomOn('bunk')) { shTab = ROOMS.findIndex(r => r.id === 'bunk'); return; }
  const k = ROOMS.findIndex(r => roomLvl(r.id) < ROOM_MAX && g.coins >= roomCost(r)); shTab = k >= 0 ? k : Math.max(0, ROOMS.findIndex(r => !roomOn(r.id))); }
function closeShelter() { state = 'play'; $('pauseBtn').style.display = 'block'; }
function restoreRoom(r) {
  const lv = roomLvl(r.id); if (lv >= ROOM_MAX) return;
  if (g.coins < roomCost(r)) { sfx('hit'); return; }
  g.coins -= roomCost(r); g.shelter[r.id] = lv + 1; g.shelterPop[r.id] = 0; sfx('build'); buzz(30);
  if (r.id === 'kitchen') { g.hq.max += 150; g.hq.hp = g.hq.max; }
  if (r.id === 'bunk') for (const s of g.soldiers) { refit(s); s.hp = s.max; }
}
// ---------- the squad page, opened from the Bunk Room ----------
let shSquad = false, shPick = -1;
const squadRoomBtn = L => ({ x: W / 2, y: L.sy + Math.min(150, L.sh * 0.45), w: 300, h: 62 });
const rosterMen = () => g.soldiers.filter(isMain).sort((a, b) => a.i - b.i);
function rosterLayout() {
  const top = 212, rh = Math.min(92, (H - 92 - top) / 7), w = (W - 30) / 2;
  return { lead: { x: W / 2, y: 106, w: W - 24, h: 52 }, ord: i => ({ x: 12 + (W - 24) / 8 * (i * 2 + 1), y: 170, w: (W - 24) / 4 - 6, h: 56 }), card: k => ({ x: 10 + w / 2 + (k % 2) * (w + 10), y: top + rh * Math.floor(k / 2) + rh / 2, w, h: rh - 8 }), pick: k => ({ x: W / 2, y: H / 2 - 90 + k * 72, w: W - 80, h: 62 }) };
}
function rosterTap(p) {
  const R = rosterLayout(), men = rosterMen();
  if (shPick >= 0) { const keys = [...Object.keys(ROLES), null], k = keys.findIndex((q, i) => inBox(p, R.pick(i))); if (k >= 0) setRole(shPick, keys[k]); else if (g.obs.length && inBox(p, R.pick(5))) { const c = card(shPick), l = [null, ...g.obs.map(o => o.id)]; c.post = l[(l.indexOf(c.post || null) + 1) % l.length]; sfx('pay'); return; } shPick = -1; return; }
  if (inBox(p, shelterLayout().close)) { shSquad = false; sfx('pay'); return; }
  if (inBox(p, R.lead)) { g.squadOwn = !g.squadOwn; if (!g.squadOwn) ltRoles(); sfx('pay'); return; }
  for (let i = 0; i < 4; i++) if (inBox(p, R.ord(i))) { setOrder(squadKeys[i]); return; }
  const k = men.findIndex((s, i) => inBox(p, R.card(i))); if (k >= 0) { shPick = men[k].i; sfx('coin'); }
}
function drawRoster() {
  const R = rosterLayout(), men = rosterMen(), L = R.lead, own = !!g.squadOwn;
  ctx.fillStyle = own ? '#3a4048' : '#1f5a34'; rr(ctx, L.x - L.w / 2, L.y - L.h / 2, L.w, L.h, 12); ctx.fill(); ctx.strokeStyle = own ? '#8a939c' : '#7dff6a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = '900 18px system-ui'; ctx.fillText(own ? '✋ You run the squad' : '🎖 The LT picks the roles', 26, L.y - 9);
  ctx.font = '600 13px system-ui'; ctx.fillStyle = '#d5dbe0'; ctx.fillText(own ? 'Nothing changes unless you change it' : 'Tap any soldier to choose for him yourself', 26, L.y + 13);
  ctx.textAlign = 'right'; ctx.font = '900 14px system-ui'; ctx.fillStyle = '#ffd24a'; ctx.fillText(own ? 'GIVE TO LT' : 'TAKE OVER', W - 26, L.y);
  squadKeys.forEach((k, i) => orderBtn(R.ord(i), k, false));
  men.forEach((s, k) => {
    const b = R.card(k), c = card(s.i), x = b.x - b.w / 2, y = b.y - b.h / 2, Q = ROLES[c.role];
    ctx.fillStyle = 'rgba(12,14,10,0.85)'; rr(ctx, x, y, b.w, b.h, 12); ctx.fill(); ctx.strokeStyle = c.own || own ? '#3fd0ff' : 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.globalAlpha = s.hp > 0 ? 1 : 0.35; drawChar('soldier' + (1 + s.i % 4), x + 28, b.y + 26, 38, 0, 0.5, false); ctx.globalAlpha = 1;
    ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui'; ctx.fillText(c.n, x + 56, b.y - 20);
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 15px system-ui'; const st = stars(c); ctx.fillText('★'.repeat(st) + '☆'.repeat(3 - st), x + b.w - 10, b.y - 20);
    ctx.textAlign = 'left'; ctx.fillStyle = '#cfe6ff'; ctx.font = '700 15px system-ui'; ctx.fillText(Q.ic + ' ' + Q.name, x + 56, b.y + 3);
    ctx.textAlign = 'right'; ctx.font = '14px system-ui'; ctx.fillText(c.own || own ? '✋' : '🎖', x + b.w - 10, b.y + 3);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x + 56, b.y + 19, b.w - 68, 6); ctx.fillStyle = s.hp > s.max * 0.35 ? '#5bea4a' : '#ff4a3a'; ctx.fillRect(x + 56, b.y + 19, (b.w - 68) * clamp(s.hp / s.max, 0, 1), 6);
    if (s.hp <= 0) { ctx.textAlign = 'left'; ctx.fillStyle = '#ff9a8a'; ctx.font = '800 12px system-ui'; ctx.fillText('back in ' + Math.max(1, Math.ceil(s.respawnT)) + 's', x + 6, b.y + b.h / 2 - 9); }
  });
  ctx.textAlign = 'center'; ctx.fillStyle = '#b9c0b4'; ctx.font = '700 13px system-ui';
  if (men.length < 14) { const b = R.card(men.length + (men.length % 2)); ctx.fillText(g.squadLvl < 4 ? 'Hire more on the +2 Soldiers pad in your base' : 'Build the second barracks for 6 more', W / 2, b.y - b.h / 2 + 22); }
  if (shPick >= 0) {
    const c = card(shPick); ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffd24a'; ctx.font = '900 26px system-ui'; ctx.fillText(c.n + '  ' + '★'.repeat(stars(c)), W / 2, H / 2 - 178);
    const nx = RANKS.find(v => v > c.xp); ctx.fillStyle = '#ddd'; ctx.font = '700 15px system-ui'; ctx.fillText('Survived ' + c.xp + (c.xp === 1 ? ' wave' : ' waves') + (nx ? ' · next ★ at ' + nx : ' · top rank'), W / 2, H / 2 - 146);
    [...Object.keys(ROLES), null].forEach((k, i) => { const b = R.pick(i), now = k && c.role === k, on = k ? now && (c.own || own) : !c.own && !own;
      ctx.fillStyle = on ? '#2fbf4a' : k ? '#2a3a4a' : '#1f4a7a'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 14); ctx.fill(); ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui'; ctx.fillText(k ? ROLES[k].ic + ' ' + ROLES[k].name + (now && !on ? '  (now)' : '') : '🎖 Let the LT decide', b.x, b.y - 11);
      ctx.font = '600 14px system-ui'; ctx.fillStyle = '#e3e9ee'; ctx.fillText(k ? ROLES[k].txt : own ? 'Works once the LT is back in charge' : 'He picks what the squad is missing', b.x, b.y + 14); });
    if (g.obs.length) { const b = R.pick(5), o = c.post && obOf(c.post); ctx.fillStyle = '#7a5a1a'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 14); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui'; ctx.fillText('📍 ' + (o ? (o.home ? o.n + ' BASE' : 'FORWARD BASE ' + o.n) : 'Main base'), b.x, b.y - 11); ctx.font = '600 14px system-ui'; ctx.fillText('Tap to send him to another base', b.x, b.y + 14); }
  }
}
const inBox = (p, b) => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.y - b.y) < b.h / 2;
function shelterTap(p) {
  if (shSquad) { rosterTap(p); return; }
  const L = shelterLayout();
  if (ROOMS[shTab].id === 'bunk' && roomOn('bunk') && g.squadLvl && inBox(p, squadRoomBtn(L))) { shSquad = true; shPick = -1; sfx('pay'); return; }
  if (inBox(p, L.close)) { closeShelter(); return; }
  if (p.y > L.tabs.y && p.y < L.tabs.y + L.tabs.h) { const i = Math.floor((p.x - 10) / L.tabs.w); if (i >= 0 && i < ROOMS.length) { shTab = i; sfx('coin'); } return; }
  if (inBox(p, L.btn)) restoreRoom(ROOMS[shTab]);
}
function drawShelter(dt) {
  const L = shelterLayout(), t = g.time, r = ROOMS[shTab], lv = roomLvl(r.id), info = ROOM_INFO[r.id];
  for (const k in g.shelterPop) g.shelterPop[k] = Math.min(1, g.shelterPop[k] + dt * 1.5);
  ctx.save();
  // concrete bunker walls with rivets and hazard stripes
  const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#3b4038'); bg.addColorStop(1, '#22261f'); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.05)'; for (let y = 0; y < H; y += 46) for (let x = (y / 46 % 2) * 40; x < W; x += 80) ctx.fillRect(x, y, 78, 44);
  for (let x = 0; x < W; x += 28) { ctx.fillStyle = (x / 28) % 2 ? '#1a1a1a' : '#e0b020'; ctx.beginPath(); ctx.moveTo(x, 66); ctx.lineTo(x + 14, 66); ctx.lineTo(x + 28, 72); ctx.lineTo(x + 14, 72); ctx.fill(); }
  // header
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd24a'; ctx.font = '900 28px system-ui'; ctx.fillText('⚔ COMMAND BUNKER', W / 2, 26);
  ctx.fillStyle = '#fff'; ctx.font = '800 16px system-ui'; ctx.fillText('● ' + Math.floor(g.coins) + ' coins   ·   👥 ' + (peopleCount() === 1 ? 'only you' : peopleCount() + ' people') + '   ·   ' + ROOMS.reduce((n, q) => n + roomLvl(q.id), 0) + '/' + ROOMS.length * ROOM_MAX + ' ★', W / 2, 52);
  if (shSquad) { const c = L.close; ctx.fillStyle = '#2fbf4a'; rr(ctx, c.x - c.w / 2, c.y - c.h / 2, c.w, c.h, 16); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 22px system-ui'; ctx.fillText('DONE', c.x, c.y + 1); drawRoster(); ctx.restore(); ctx.textBaseline = 'alphabetic'; return; }
  // tabs
  ROOMS.forEach((q, i) => {
    const x = 10 + i * L.tabs.w, y = L.tabs.y, w = L.tabs.w - 4, sel = i === shTab, ql = roomLvl(q.id), can = ql < ROOM_MAX && g.coins >= roomCost(q);
    ctx.fillStyle = sel ? '#ffd24a' : ql ? '#4d5a44' : '#2e322b'; rr(ctx, x, y, w, L.tabs.h, 10); ctx.fill();
    ctx.strokeStyle = sel ? '#fff4c0' : 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.globalAlpha = ql || sel ? 1 : 0.55; ctx.font = '28px system-ui'; ctx.fillText(ROOM_IC[q.id], x + w / 2, y + 28); ctx.globalAlpha = 1;
    ctx.font = '900 15px system-ui'; for (let k = 0; k < ROOM_MAX; k++) { ctx.fillStyle = k < ql ? (sel ? '#8a4a00' : '#ffd24a') : sel ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.2)'; ctx.fillText('★', x + w / 2 + (k - 1) * 15, y + 59); }
    if (can) { ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(x + w - 8, y + 8, 7, 0, 6.283); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 10px system-ui'; ctx.fillText('!', x + w - 8, y + 9); }
  });
  // the open room
  ctx.fillStyle = '#14160f'; rr(ctx, 6, L.sy - 4, W - 12, L.sh + 8, 14); ctx.fill();
  { const k = 1.5; ctx.save(); ctx.translate(10, L.sy); ctx.scale(k, k); drawRoom(r, 0, 0, (W - 20) / k, L.sh / k, shTab, t, true); ctx.restore(); }
  if (r.id === 'bunk' && g.squadLvl) { const b = squadRoomBtn(L); if (lv) { ctx.fillStyle = '#2a6ab0'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 16); ctx.fill(); ctx.strokeStyle = '#bfe0ff'; ctx.lineWidth = 2; ctx.stroke(); ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '900 21px system-ui'; ctx.fillText('👥 MANAGE THE SQUAD', b.x, b.y + 1); } }
  // army stencil of the floor's name on its wall
  ctx.save(); ctx.textAlign = 'right'; ctx.font = '900 34px system-ui'; ctx.fillStyle = lv ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.25)';
  ctx.fillText(r.name.toUpperCase(), W - 24, L.sy + L.sh * 0.46); ctx.font = '900 18px system-ui'; ctx.fillText('LEVEL B' + (shTab + 1) + '  ·  ' + (lv ? 'ONLINE' : 'OFFLINE'), W - 24, L.sy + L.sh * 0.46 + 28); ctx.restore();
  // card: what it is, what it does now, what the next ★ adds
  const cx = 16, cw = W - 32, cy = L.cy, ch = L.btn.y - L.btn.h / 2 - 12 - cy;
  ctx.fillStyle = 'rgba(12,14,10,0.85)'; rr(ctx, cx, cy, cw, ch, 14); ctx.fill(); ctx.strokeStyle = r.light; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'left'; ctx.fillStyle = lv ? r.light : '#fff'; ctx.font = '900 24px system-ui'; ctx.fillText(ROOM_IC[r.id] + ' ' + r.name.toUpperCase(), cx + 16, cy + 26);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 22px system-ui'; ctx.fillText('★'.repeat(lv) + '☆'.repeat(ROOM_MAX - lv), cx + cw - 14, cy + 26);
  ctx.textAlign = 'left'; ctx.fillStyle = '#cfd3c8'; ctx.font = '600 15px system-ui';
  let ty = cy + 56; wrapText(info.d, cx + 16, ty, cw - 32, 20); ty += 20 * Math.ceil(ctx.measureText(info.d).width / (cw - 40));
  ty += 8;
  const row = (lab, txt, col) => { ctx.fillStyle = 'rgba(255,255,255,0.07)'; rr(ctx, cx + 12, ty - 16, cw - 24, 34, 8); ctx.fill(); ctx.fillStyle = col; ctx.font = '900 13px system-ui'; ctx.fillText(lab, cx + 22, ty + 1); ctx.fillStyle = '#fff'; ctx.font = '800 16px system-ui'; ctx.fillText(txt, cx + 92, ty + 1); ty += 42; };
  row('NOW', info.now(lv), lv ? '#7dff6a' : '#9a9a9a');
  if (lv < ROOM_MAX) row('NEXT ★', info.next(lv), '#ffd24a'); else row('MAX', 'Fully restored', '#ffd24a');
  // build button
  const b = L.btn;
  if (lv < ROOM_MAX) {
    const cost = roomCost(r), can = g.coins >= cost;
    ctx.fillStyle = can ? (lv ? '#e09a1a' : '#2fbf4a') : 'rgba(90,95,104,0.95)'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 16); ctx.fill();
    if (can) { ctx.strokeStyle = 'rgba(255,230,120,' + (0.5 + 0.5 * Math.sin(t * 5)) + ')'; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '900 22px system-ui';
    ctx.fillText((lv ? 'UPGRADE TO ' + '★'.repeat(lv + 1) : 'RESTORE') + '  ● ' + cost, b.x, b.y - (can ? 0 : 8));
    if (!can) { ctx.font = '700 13px system-ui'; ctx.fillStyle = '#ffb0a0'; ctx.fillText('need ' + (cost - Math.floor(g.coins)) + ' more coins', b.x, b.y + 16); }
  } else { ctx.textAlign = 'center'; ctx.fillStyle = '#7dff6a'; ctx.font = '900 22px system-ui'; ctx.fillText('✔ FLOOR AT FULL STRENGTH', b.x, b.y); }
  // bonuses already working, as a strip of chips
  const on = ROOMS.filter(q => roomOn(q.id)); ctx.font = '800 12px system-ui'; ctx.textAlign = 'center';
  let bx = 14, by = H - 112;
  if (!on.length) { ctx.fillStyle = '#9a9a9a'; ctx.fillText('No floors restored yet: every floor makes your army stronger', W / 2, by + 12); }
  for (const q of on) { const txt = ROOM_IC[q.id] + ' ' + ROOM_INFO[q.id].now(roomLvl(q.id)).split(' · ')[0], tw = ctx.measureText(txt).width + 16; if (bx + tw > W - 10) break; ctx.fillStyle = 'rgba(125,255,106,0.16)'; rr(ctx, bx, by, tw, 24, 12); ctx.fill(); ctx.fillStyle = '#c8ffbc'; ctx.fillText(txt, bx + tw / 2, by + 13); bx += tw + 6; }
  const c = L.close; ctx.fillStyle = '#2fbf4a'; rr(ctx, c.x - c.w / 2, c.y - c.h / 2, c.w, c.h, 16); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '900 22px system-ui'; ctx.fillText('BACK TO BATTLE', c.x, c.y + 1);
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}
// who lives in the bunker: the LT at his desk, the squad and Sergeant Stone in the Bunk Room
const mainSquad = () => g.soldiers.filter(s => !s.home.ob && s.hp > 0);
function roomFolk(id) {
  if (id === 'command') return g.lt && g.lt.hp > 0 ? [{ skin: 'lt', tag: 'LT' }] : [];
  if (id === 'bunk') return mainSquad().sort((a, b) => (b.chief ? 1 : 0) - (a.chief ? 1 : 0)).slice(0, 7).map(s => s.chief ? { skin: 'elite', tag: 'SGT STONE' } : { skin: 'soldier' + (1 + s.i % 4) });
  return null;
}
const peopleCount = () => 1 + (g.lt ? 1 : 0) + mainSquad().length;
function drawFolk(id, x, fy, w, t) {
  const F = roomFolk(id); if (!F) return;
  F.forEach((q, k) => {
    const sx = x + w * (F.length === 1 ? 0.6 : 0.1 + 0.8 * k / (F.length - 1)) + Math.sin(t * 0.7 + k * 2) * 4;
    drawChar(q.skin, sx, fy + 2, 40, 0, k % 2 ? 2.6 : 0.5, false);
    if (q.tag) { ctx.save(); ctx.font = '900 9px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; const tx = clamp(sx, x + 32, x + w - 32); ctx.strokeText(q.tag, tx, fy - 54); ctx.fillStyle = '#ffd24a'; ctx.fillText(q.tag, tx, fy - 54); ctx.restore(); }
  });
}
function drawRoom(r, x, y, w, h, i, t, bare) {
  const on = roomOn(r.id), pop = on ? g.shelterPop[r.id] ?? 1 : 0, fy = y + h - 14;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  // back wall
  const gr = ctx.createLinearGradient(0, y, 0, fy);
  if (on) { gr.addColorStop(0, r.wall[0]); gr.addColorStop(1, r.wall[1]); } else { gr.addColorStop(0, '#6d6458'); gr.addColorStop(1, '#4a4238'); }
  ctx.fillStyle = gr; ctx.fillRect(x, y, w, h);
  // window
  const wx = x + w * 0.42, wy = y + 18, ww = 84, wh = Math.min(56, h * 0.36);
  ctx.fillStyle = '#f2c98e'; ctx.fillRect(wx, wy, ww, wh);
  ctx.strokeStyle = on ? '#2a2a2a' : '#3a2a1a'; ctx.lineWidth = 3; ctx.strokeRect(wx, wy, ww, wh);
  for (let k = 1; k < 6; k++) { ctx.beginPath(); ctx.moveTo(wx + k * ww / 6, wy); ctx.lineTo(wx + k * ww / 6, wy + wh); ctx.stroke(); }
  if (!on) {
    // ruined: cracks, rubble and dusty light through a hole in the roof
    ctx.strokeStyle = 'rgba(30,22,14,0.6)'; ctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) { const cx = x + 40 + ((k * 137 + i * 61) % (w - 160)); ctx.beginPath(); ctx.moveTo(cx, y + 6); ctx.lineTo(cx + 12, y + 26); ctx.lineTo(cx - 4, y + 44); ctx.lineTo(cx + 8, y + 62); ctx.stroke(); }
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; const lg = ctx.createLinearGradient(0, y, 0, fy);
    lg.addColorStop(0, 'rgba(255,220,150,0.28)'); lg.addColorStop(1, 'rgba(255,220,150,0)'); ctx.fillStyle = lg;
    const bx = x + 70 + (i * 90) % 160; ctx.beginPath(); ctx.moveTo(bx, y); ctx.lineTo(bx + 50, y); ctx.lineTo(bx + 110, fy); ctx.lineTo(bx + 20, fy); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#5a4e40';
    for (let k = 0; k < 7; k++) { const rx = x + 20 + ((k * 89 + i * 41) % (w - 170)); ctx.beginPath(); ctx.ellipse(rx, fy, 10 + (k % 3) * 7, 6 + (k % 2) * 4, 0, Math.PI, 0); ctx.fill(); }
  } else {
    ctx.globalAlpha = pop;
    // ceiling light strip
    ctx.fillStyle = r.light; ctx.shadowColor = r.light; ctx.shadowBlur = 14; ctx.fillRect(x + w * 0.2, y + 5, w * 0.3, 5); ctx.shadowBlur = 0;
    furniture(r.id, x, fy, w);
    roomExtras(r, x, y, fy, w, roomLvl(r.id), t);
    // survivors going about their day (the crew of a working floor)
    if (!roomFolk(r.id)) for (let k = 0; k < 1 + roomLvl(r.id); k++) {
      const span = w - 220, ph = t * (0.12 + k * 0.05) + i + k * 0.5, f = (ph % 2 < 1) ? ph % 1 : 1 - ph % 1;
      const sx = x + 40 + span * ((f + k * 0.37) % 1), dir = (ph % 2 < 1) ? 0 : Math.PI;
      drawChar('soldier' + (1 + (i + k) % 4), sx, fy + 2, 40, Math.floor(t * 8 + k * 2), dir, false);
    }
    ctx.globalAlpha = 1;
  }
  drawFolk(r.id, x, fy, w, t);   // they camp in the rubble until you fix the floor
  // floor slab
  ctx.fillStyle = on ? '#9a8a78' : '#5e554a'; ctx.fillRect(x, fy, w, 14);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x, fy + 10, w, 4);
  ctx.restore();
  if (bare) { if (!on) { ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(ctx, x + w / 2 - 110, y + h * 0.3 - 22, 220, 44, 12); ctx.fill(); ctx.fillStyle = '#ffb02e'; ctx.font = '900 20px system-ui'; ctx.fillText('⚠ RUINED FLOOR', x + w / 2, y + h * 0.3); ctx.restore(); } return; }
  // label
  ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(ctx, x + 8, y + 8, 200, 50, 10); ctx.fill();
  ctx.fillStyle = on ? '#7dff6a' : '#fff'; ctx.font = '900 18px system-ui'; ctx.fillText(r.name, x + 18, y + 24);
  ctx.fillStyle = '#ddd'; ctx.font = '700 12px system-ui'; ctx.fillText(r.perk, x + 18, y + 45);
  const lv = roomLvl(r.id);
  if (lv) { ctx.textAlign = 'right'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 20px system-ui'; ctx.fillText('★'.repeat(lv) + '☆'.repeat(ROOM_MAX - lv), x + w - 14, y + 22); }
  if (lv < ROOM_MAX) {
    const cost = roomCost(r), can = g.coins >= cost, bw = 200, bx = x + 8, by = y + 64;
    ctx.fillStyle = can ? (lv ? '#e09a1a' : '#2fbf4a') : 'rgba(90,95,104,0.92)'; rr(ctx, bx, by, bw, 40, 12); ctx.fill();
    if (can) { ctx.strokeStyle = 'rgba(255,230,120,' + (0.5 + 0.5 * Math.sin(t * 5)) + ')'; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '900 16px system-ui'; ctx.fillText((lv ? '★ UPGRADE ● ' : 'RESTORE ● ') + cost, bx + bw / 2, by + 21);
  } else { ctx.textAlign = 'right'; ctx.fillStyle = '#7dff6a'; ctx.font = '900 14px system-ui'; ctx.fillText('MAX LEVEL', x + w - 14, y + 46); }
  ctx.restore();
}
// what a floor gains as it levels up: plants and pictures, then a rug, neon trim and a second lamp
function roomExtras(r, x, y, fy, w, lv, t) {
  if (lv >= 2) {
    for (const [px, py] of [[x + w * 0.36, y + 30], [x + w * 0.62, y + 30]]) {
      ctx.strokeStyle = '#3a2a1a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, y + 10); ctx.lineTo(px, py); ctx.stroke();
      ctx.fillStyle = '#b0683a'; ctx.fillRect(px - 8, py, 16, 12);
      ctx.fillStyle = '#5fbf3a'; for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(px - 8 + k * 4, py + 14 + (k % 2) * 8, 3, 7, 0.3 * (k - 2), 0, 6.283); ctx.fill(); }
    }
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(x + 12, y + 68, 44, 32); ctx.fillStyle = r.light; ctx.globalAlpha *= 0.7; ctx.fillRect(x + 16, y + 72, 36, 24); ctx.globalAlpha /= 0.7;
    ctx.fillStyle = '#d9b070'; ctx.fillRect(x, fy - 4, w, 4);
  }
  if (lv >= 3) {
    ctx.fillStyle = 'rgba(160,40,50,0.55)'; ctx.beginPath(); ctx.ellipse(x + w * 0.42, fy - 2, 90, 9, 0, 0, 6.283); ctx.fill();
    ctx.save(); ctx.shadowColor = r.light; ctx.shadowBlur = 16; ctx.fillStyle = r.light; ctx.globalAlpha *= 0.6 + 0.3 * Math.sin(t * 2);
    ctx.fillRect(x, fy - 9, w - 125, 3); ctx.fillRect(x + w * 0.58, y + 5, w * 0.2, 5); ctx.restore();
  }
}
function furniture(id, x, fy, w) {
  const box = (bx, by, bw, bh, c) => { ctx.fillStyle = c; ctx.fillRect(bx, by, bw, bh); };
  if (id === 'bunk') {
    for (const bx of [x + 20, x + 150]) { box(bx, fy - 34, 110, 22, '#5a3a30'); box(bx + 4, fy - 44, 100, 14, '#f0d8d0'); box(bx + 30, fy - 44, 74, 14, '#b85a6a'); box(bx + 4, fy - 52, 22, 10, '#fff'); }
    box(x + w - 250, fy - 60, 12, 48, '#3a2a22'); ctx.fillStyle = '#ffd890'; ctx.beginPath(); ctx.arc(x + w - 244, fy - 64, 9, 0, 6.283); ctx.fill();
  } else if (id === 'farm') {
    for (const bx of [x + 20, x + 160]) { box(bx, fy - 74, 120, 74, '#2a3440'); for (let k = 0; k < 3; k++) { box(bx + 6, fy - 66 + k * 22, 108, 4, '#9fd8ff'); for (let j = 0; j < 6; j++) { ctx.fillStyle = '#8cd94a'; ctx.beginPath(); ctx.arc(bx + 15 + j * 18, fy - 56 + k * 22, 7, 0, 6.283); ctx.fill(); } } }
    box(x + w - 260, fy - 50, 60, 50, '#5a6878'); box(x + w - 252, fy - 44, 44, 8, '#9fd8ff');
  } else if (id === 'kitchen') {
    box(x + 16, fy - 80, 46, 80, '#c8ccd2'); box(x + 38, fy - 70, 3, 30, '#666');
    box(x + 70, fy - 40, 130, 40, '#e8d2b0'); box(x + 70, fy - 44, 130, 6, '#8a6a4a');
    box(x + 110, fy - 86, 50, 18, '#9aa0a8'); box(x + 126, fy - 104, 18, 20, '#9aa0a8');
    box(x + 220, fy - 34, 90, 8, '#8a5a32'); box(x + 230, fy - 26, 6, 26, '#6a4222'); box(x + 294, fy - 26, 6, 26, '#6a4222');
    ctx.fillStyle = '#ff9a3a'; ctx.beginPath(); ctx.arc(x + 265, fy - 40, 7, 0, 6.283); ctx.fill();
  } else if (id === 'hangar') {
    box(x + 20, fy - 10, 260, 10, '#3a3f46'); ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.strokeRect(x + 30, fy - 8, 240, 6); ctx.setLineDash([]);
    drawVeh('heli', x + 150, fy - 16, 0.25, { s: 0.8, flat: 1 }); if (roomLvl('hangar') >= 2) drawVeh('drone', x + 300, fy - 30, 2.6, { s: 0.8, flat: 1 });
  } else if (id === 'command') {
    box(x + 20, fy - 92, 150, 60, '#1c2a22'); ctx.strokeStyle = '#7dff6a'; ctx.lineWidth = 2; ctx.strokeRect(x + 26, fy - 86, 138, 48);
    ctx.fillStyle = 'rgba(125,255,106,0.6)'; for (const [mx, my] of [[60, -70], [100, -58], [130, -76]]) { ctx.beginPath(); ctx.arc(x + mx, fy + my, 4, 0, 6.283); ctx.fill(); }
    box(x + 190, fy - 36, 120, 10, '#5a4a32'); box(x + 196, fy - 26, 8, 26, '#3a2a1a'); box(x + 298, fy - 26, 8, 26, '#3a2a1a'); box(x + 210, fy - 46, 80, 10, '#c9b47a');
  } else if (id === 'garage') {
    box(x + 20, fy - 6, 300, 6, '#2a2a2a');
    drawVeh('jeep', x + 70, fy - 14, 0.4, { s: 0.85, flat: 1 }); if (roomLvl('garage') >= 2) drawVeh('apc', x + 160, fy - 16, 0.4, { s: 0.6, flat: 1 });
    if (roomLvl('garage') >= 3) drawVeh('tank', x + 262, fy - 16, 2.7, { s: 0.6, flat: 1 }); else {
    box(x + 210, fy - 60, 70, 60, '#4a4f56'); for (let k = 0; k < 3; k++) box(x + 216, fy - 54 + k * 18, 58, 4, '#8a8f96'); }
  } else if (id === 'armory') {
    drawVeh('art', x + 78, fy - 14, 0.4, { s: 0.75, flat: 1 }); vehFrame('crate_body', 0, x + 180, fy - 10, 0.9); vehFrame('crate_body', 0, x + 226, fy - 8, 0.7); if (roomLvl('armory') >= 3) drawVeh('mech', x + 290, fy - 8, 2.4, { s: 0.62, flat: 1 });
  } else if (id === 'radar') {
    vehFrame('radar_body', 0, x + 80, fy - 14, 1.1); box(x + 170, fy - 60, 110, 46, '#0e2a22'); ctx.strokeStyle = '#7fffd0'; ctx.lineWidth = 2; ctx.strokeRect(x + 174, fy - 56, 102, 38);
  } else if (id === 'work') {
    box(x + 18, fy - 86, 130, 70, '#3a4048');
    ctx.strokeStyle = '#1a1c20'; ctx.lineWidth = 5; for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 32 + k * 30, fy - 78); ctx.lineTo(x + 32 + k * 30, fy - 26); ctx.stroke(); }
    box(x + 160, fy - 38, 120, 10, '#7a5a3a'); box(x + 166, fy - 28, 8, 28, '#5a3a22'); box(x + 268, fy - 28, 8, 28, '#5a3a22');
    box(x + 190, fy - 52, 40, 14, '#6a7a5a');
    for (const [bx, bw] of [[x + w - 250, 44], [x + w - 210, 34]]) { box(bx, fy - bw, bw, bw, '#8a6a3a'); ctx.strokeStyle = '#5a4020'; ctx.lineWidth = 2; ctx.strokeRect(bx, fy - bw, bw, bw); }
  }
}
function drawShelterBtn() {
  const b = shelterBtn(), can = ROOMS.some(r => roomLvl(r.id) < ROOM_MAX && g.coins >= roomCost(r));
  ctx.save(); ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 3, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#b07a42'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
  ctx.font = '26px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🏠', b.x, b.y + 1);
  if (can) { ctx.fillStyle = '#ff3b30'; ctx.beginPath(); ctx.arc(b.x + 22, b.y - 22, 8, 0, 6.283); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '900 12px system-ui'; ctx.fillText('!', b.x + 22, b.y - 21); }
  ctx.restore(); ctx.textBaseline = 'alphabetic';
}

// ---------- input ----------
function toLocal(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }; }
canvas.addEventListener('pointerdown', e => {
  audioInit();
  if (state === 'shelter') { shelterTap(toLocal(e)); return; }
  if (state === 'perk') { perkTap(toLocal(e)); return; }
  if (state === 'fly') { if (inBox(toLocal(e), flySkip())) flyEnd(); return; }
  if (state !== 'play') return;
  if (g.pick) { pickTap(toLocal(e)); return; }
  if (g.dig) { if (!touches.size) digDown(toLocal(e)); return; }
  if (g.squadMenu) { squadTap(toLocal(e)); return; }
  if (g.unitMenu) { unitTap(toLocal(e)); return; }
  if (g.missMenu) { missTap(toLocal(e)); return; }
  if (g.bigMap) { mapTap(toLocal(e)); return; }
  { const p = toLocal(e), M = miniBox(); if (p.x > M.x && p.x < M.x + M.w && p.y > M.y && p.y < M.y + M.h) { g.bigMap = true; g.joy = null; sfx('pay'); return; } }
  const p = toLocal(e), sb = strikeBtn();
  if ((g.openW || g.squadLvl) && !g.carAim && !g.heliAim && !g.bigMap && [0, 1].slice(0, (g.openW ? 1 : 0) + (g.squadLvl ? 1 : 0)).some(i => { const b = missPill(i); return inBox(p, { x: b.x, y: b.y, w: b.w + 8, h: b.h + 8 }); })) { g.missMenu = true; g.joy = null; sfx('pay'); return; }
  { const m = heliModeBtn(), h = g.heli; if ((g.heliAim || (h && h.st === 'fly')) && Math.hypot(p.x - m.x, p.y - m.y) < m.r + 8) { g.heliMode = g.heliMode === 'atk' ? 'def' : 'atk'; if (h) h.mode = g.heliMode; sfx('pay'); return; } }
  { const hb = heliBtn(); if (roomOn('hangar') && Math.hypot(p.x - hb.x, p.y - hb.y) < hb.r + 8) { const h = g.heli; if (h && h.st === 'back') { sfx('deny'); return; } if (h && h.st === 'pad' && h.cd > 0) { sfx('deny'); return; } g.heliAim = !g.heliAim; g.carAim = false; sfx('pay'); return; } }
  { const cb = carBtn(); if (g.car && Math.hypot(p.x - cb.x, p.y - cb.y) < cb.r + 8) { if (!g.car) { sfx('deny'); g.texts.push({ x: g.hero.x, y: g.hero.y - 100, text: '🚙 Restore the Motor Pool in the 🏠 shelter', t: 0 }); return; } if (g.car.st === 'wreck') { sfx('deny'); return; } if (g.carAim) { if ((g.carPlan || []).length) carGo(); else g.carAim = false; } else carAimStart(); return; } }
  if (ordTap(p)) return;
  if (fortTap(p)) return;
  if (g.carAim) { carTap(p); return; }
  if (g.heliAim) { heliTap(p); return; }
  const CB = carryBtns(), inR = r => Math.abs(p.x - r.x) < r.w / 2 && Math.abs(p.y - r.y) < r.h / 2;
  if (g.carry && inR(CB.place)) { carryPlace(); return; }
  if (g.carry && inR(CB.cancel)) { carryCancel(); return; }
  const lb = linkBase(); if (lb && inR(routeBtn())) { openPick(lb); return; }
  if (!g.carry && nearTower() && inR(CB.place)) { pickTower(nearTower()); return; }
  const hb = shelterBtn(); if (Math.hypot(p.x - hb.x, p.y - hb.y) < hb.r + 8) { openShelter(); return; }
  if (g.wave >= 2 && Math.hypot(p.x - sb.x, p.y - sb.y) < sb.r + 8) { airstrike(); return; }
  const vb = speedBtn(); if (Math.hypot(p.x - vb.x, p.y - vb.y) < vb.r + 8) { g.fast = !g.fast; sfx('pay'); return; }
  if (pinch || touches.size >= 1) return;   // a second finger starts a pinch instead (touches is filled by the listener below)
  tapAt = { x: p.x, y: p.y, t: Date.now(), lt: ltHit(p), unit: unitHit(p) };
  g.joy = { on: true, id: e.pointerId, sx: p.x, sy: p.y, x: p.x, y: p.y };
  try { canvas.setPointerCapture(e.pointerId); } catch (er) {}
});
// pinch (two fingers) or mouse wheel: zoom the camera in or out
const touches = new Map(); let pinch = null;
function setZoom(z) { ZOOM = clamp(z, 0.55, 1.15); try { localStorage.setItem('lg_zoom', ZOOM.toFixed(3)); } catch (e) {} if (g) snapCam(); }
canvas.addEventListener('pointerdown', e => {
  touches.set(e.pointerId, toLocal(e));
  if (touches.size === 2 && state === 'play') { const [a, b] = [...touches.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: ZOOM }; if (g && g.joy) g.joy.on = false; }
});
canvas.addEventListener('pointermove', e => {
  if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, toLocal(e));
  if (state === 'play' && g && g.dig) {
    const P = g.dig;
    if (pinch && touches.size === 2) { const [a, b] = [...touches.values()], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2; if (P.down && !P.down.stop) { P.items = P.items.filter(q => q.grp !== P.down.grp); P.down.stop = true; } if (P.pin) { g.cam.x -= (x - P.pin.x) / ZOOM; g.cam.y -= (y - P.pin.y) / ZOOM; } P.pin = { x, y }; digZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, x, y); }
    else if (touches.size === 1) digMove(toLocal(e));
    return;
  }
  if (state === 'play' && g && g.pick) {
    const P = g.pick;
    if (pinch && touches.size === 2) { const [a, b] = [...touches.values()], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2; if (P.pin) { g.cam.x -= (x - P.pin.x) / ZOOM; g.cam.y -= (y - P.pin.y) / ZOOM; } P.pin = { x, y }; pickZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, x, y); if (P.down) P.down.moved = true; }
    else if (P.down && touches.size === 1) { const p = toLocal(e), D = P.down; if (D.moved || Math.hypot(p.x - D.x, p.y - D.y) > 9) { if (D.moved) { g.cam.x -= (p.x - D.lx) / ZOOM; g.cam.y -= (p.y - D.ly) / ZOOM; } D.moved = true; D.lx = p.x; D.ly = p.y; P.view = 'free'; } }
    return;
  }
  if (pinch && touches.size === 2) { const [a, b] = [...touches.values()]; setZoom(pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d); }
});
const endTouch = e => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; };
canvas.addEventListener('pointerup', endTouch); canvas.addEventListener('pointercancel', endTouch);
canvas.addEventListener('wheel', e => { if (state === 'play') { e.preventDefault(); if (g.dig) { const p = toLocal(e); digZoom(ZOOM * (e.deltaY > 0 ? 0.88 : 1.14), p.x, p.y); return; } if (g.pick) { const p = toLocal(e); pickZoom(ZOOM * (e.deltaY > 0 ? 0.88 : 1.14), p.x, p.y); return; } setZoom(ZOOM * (e.deltaY > 0 ? 0.92 : 1.08)); } }, { passive: false });
canvas.addEventListener('pointermove', e => { if (state === 'play' && g && g.pick && g.pick.drag) pickPoint(toLocal(e), false); });
canvas.addEventListener('pointerup', e => { if (g && g.dig) { g.dig.pin = null; if (!touches.size) digUp(toLocal(e)); return; } const P = g && g.pick; if (!P) return; P.drag = false; P.pin = null; const D = P.down; if (D && !D.moved && touches.size === 0) pickPoint(toLocal(e), true); if (D && touches.size === 1) { const [a] = [...touches.values()]; D.moved = true; D.lx = a.x; D.ly = a.y; } else P.down = null; });
canvas.addEventListener('pointermove', e => { if (g && g.joy && g.joy.on && g.joy.id === e.pointerId) { const p = toLocal(e); g.joy.x = p.x; g.joy.y = p.y; } });
// a quick tap (not a drag) that landed on the LT opens his orders
let tapAt = null;
canvas.addEventListener('pointerup', e => { const a = tapAt; tapAt = null; if (!a || !(a.lt || a.unit) || state !== 'play' || !g || touches.size > 1) return; const p = toLocal(e); if (Date.now() - a.t < 350 && Math.hypot(p.x - a.x, p.y - a.y) < 16) { if (a.lt) g.squadMenu = true; else g.unitMenu = a.unit; g.joy = null; sfx('pay'); } });
const endJoy = e => { if (g && g.joy && g.joy.id === e.pointerId) g.joy.on = false; };
canvas.addEventListener('pointerup', endJoy); canvas.addEventListener('pointercancel', endJoy);
window.addEventListener('keydown', e => { if (g) g.keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = true; if (e.key === 'Escape' && state === 'play') pause(); });
window.addEventListener('keyup', e => { if (g) g.keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = false; });

// ---------- save / load: the whole run is kept on the device and picked up again from the menu ----------
const RUN_KEY = 'lg_run_v1';
const RUN_SKIP = new Set(['fx', 'tracers', 'bolts', 'missiles', 'globs', 'texts', 'arcs', 'bombs', 'plane', 'joy', 'keys', 'pick', 'dig', 'banner', 'carry', 'heliRk', 'salvo', 'heliAim', 'carAim', 'carPlan', 'bigMap', 'perkOffer', 'nightC', 'fortMenu', 'ordAim', 'squadMenu', 'unitMenu', 'missMenu', 'nestAim', 'emp', 'hs', 'nextHot']);
function runStatics() {
  const m = new Map(), r = {}, add = (k, o) => { if (o && typeof o === 'object') { m.set(o, k); r[k] = o; } };
  STEPS_SAVED.forEach((o, i) => add('STEPS' + i, o)); AREAS.forEach((o, i) => add('AREAS' + i, o)); SITES.forEach((o, i) => add('SITES' + i, o)); SPOTS.forEach((o, i) => add('SPOTS' + i, o));
  EDGES.forEach((o, i) => add('EDGES' + i, o)); GUNS.forEach((o, i) => add('GUNS' + i, o)); ROOMS.forEach((o, i) => add('ROOMS' + i, o)); OB_LVL.forEach((o, i) => add('OBL' + i, o));
  for (const k in NODES) add('NODE_' + k, NODES[k]); for (const k in TOWER) add('TOWER_' + k, TOWER[k]); for (const k in ZT) add('ZT_' + k, ZT[k]);
  for (const q of SECTIONS) if (!q.ob) add('SEC_' + q.id, q); for (const k in GATES) if (!GATES[k].ob) add('GATE_' + k, GATES[k]);
  add('C', C);
  return { m, r };
}
function packRun() {
  const { m } = runStatics(), ids = new Map(), objs = [];
  const enc = v => {
    if (typeof v === 'function') return undefined;
    if (typeof v === 'number') return isFinite(v) ? v : { $n: String(v) };
    if (v === null || typeof v !== 'object') return v;
    if (m.has(v)) return { $s: m.get(v) };
    if (ids.has(v)) return { $r: ids.get(v) };
    if (typeof HTMLElement !== 'undefined' && (v instanceof HTMLElement || v instanceof ImageBitmap)) return undefined;
    const id = objs.length; ids.set(v, id); objs.push(null);
    let out;
    if (v instanceof Set) out = { t: 's', v: [...v].map(enc) };
    else if (v instanceof Map) out = { t: 'm', v: [...v].map(([a, b]) => [enc(a), enc(b)]) };
    else if (Array.isArray(v)) out = { t: 'a', v: v.map(enc) };
    else { const o = {}; for (const k in v) { const e = enc(v[k]); if (e !== undefined) o[k] = e; } out = { t: 'o', v: o }; }
    objs[id] = out; return { $r: id };
  };
  const gg = {}; for (const k in g) if (!RUN_SKIP.has(k)) gg[k] = g[k];
  // a tower being carried goes back to where it was; a forward base being carried is refunded
  const c = g.carry; if (c && c.kind === 'ob') gg.coins = g.coins + (c.cost || 0);
  const ct = c && c.kind === 'tower' ? [c.s.x, c.s.y] : null; if (ct) { c.s.x = c.ox; c.s.y = c.oy; c.s.carried = false; }
  const root = enc({ g: gg, secs: SECTIONS.filter(q => q.ob), gates: Object.values(GATES).filter(q => q.ob), scenery });
  if (ct) { c.s.x = ct[0]; c.s.y = ct[1]; c.s.carried = true; }
  return { v: 1, root, objs, map: mapNo(), lay: g.lay || 0, region: g.region || 1, wave: g.wave, t: Date.now() };
}
function unpackRun(D) {
  const { r } = runStatics(), made = D.objs.map(o => o.t === 's' ? new Set() : o.t === 'm' ? new Map() : o.t === 'a' ? [] : {});
  const dec = v => v === null || typeof v !== 'object' ? v : '$n' in v ? Number(v.$n) : '$s' in v ? r[v.$s] : '$r' in v ? made[v.$r] : v;
  D.objs.forEach((o, i) => { const T = made[i];
    if (o.t === 's') for (const x of o.v) T.add(dec(x)); else if (o.t === 'm') for (const [a, b] of o.v) T.set(dec(a), dec(b));
    else if (o.t === 'a') for (const x of o.v) T.push(dec(x)); else for (const k in o.v) T[k] = dec(o.v[k]); });
  return dec(D.root);
}
function saveRun() {
  if (!g || g.over || g.won || state === 'menu' || g.wave < 1) return;
  try { localStorage.setItem(RUN_KEY, JSON.stringify(packRun())); } catch (e) {}
}
function clearRun() { try { localStorage.removeItem(RUN_KEY); } catch (e) {} }
function runInfo() { try { const D = JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); return D && D.v === 1 ? D : null; } catch (e) { return null; } }
function loadRun() {
  const D = runInfo(); if (!D) return false;
  newGame(); const lay = D.lay || 0; applyMap(lay); resetBase();   // saves from before the maps were different keep the first layout
  let R; try { R = unpackRun(D); } catch (e) { newGame(); return false; }
  g = Object.assign(R.g, { fx: [], tracers: [], bolts: [], missiles: [], globs: [], texts: [], arcs: [], bombs: [], plane: null, joy: null, keys: {}, pick: null, banner: { text: 'WELCOME BACK', t: 0, col: '#7dff6a', sub: 'REGION ' + (R.g.region || 1) + ' · WAVE ' + R.g.wave }, carry: null, heliRk: [], heliAim: false, carAim: false, bigMap: false });
  for (const q of R.secs) { SECTIONS.push(q); SEC[q.id] = q; }
  for (const q of R.gates) GATES[q.id] = q;
  if (!g.beats) g.beats = Object.assign({}, g.lt ? { lt: 1 } : {}, g.squadLvl ? { squad: 1 } : {});
  if (!g.crates) for (const a of AREAS) if (g.areas.has(a.id)) addRuins(a, a.id === 'home' ? 1 : 2);
  if (!g.openW && g.areas.has('west')) g.openW = Math.min(3, g.wave);
  if (g.map == null) g.map = ((g.region || 1) - 1) % 4; g.lay = lay;
  if (g.expanded) { C.y1 = EXP_Y1; SEC.wB1.y = SEC.wB2.y = EXP_Y1 - 30; }
  placeSections(); scenery = R.scenery || scenery; sceneryVer++; buildBackground(); snapCam();
  return true;
}
setInterval(() => { if (state === 'play') saveRun(); }, 20000);

// ---------- screens ----------
const $ = id => document.getElementById(id);
function show(id) { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id); $('pauseBtn').style.display = id ? 'none' : (state === 'play' ? 'block' : 'none'); }
function play() { audioInit(); clearRun(); newGame(); state = 'play'; show(null); $('pauseBtn').style.display = 'block'; if (g.region > 1) offerPerks(); storyRegion(); }
function pause() { if (state !== 'play') return; if (g.pick) closePick(); if (g.dig) closeDig(); state = 'pause'; show('pause'); saveRun(); }
function resume() { state = 'play'; show(null); $('pauseBtn').style.display = 'block'; }
function soundLabel() { $('soundBtn').textContent = 'Sound: ' + (save.sound ? 'On' : 'Off'); }
// ---------- the opening: the commander is flown in and dropped at the HQ ----------
let fly = null;
function flyIn(id, back, done) {
  const S = STORY[id], D = S.lines.map(([, t]) => Math.max(2.2, 1.1 + t.split(' ').length * 0.23)), T = D.reduce((a, b) => a + b, 0) + 0.6;
  fly = { S, D, T, t: 0, back, done, x: g.hero.x, y1: g.hero.y, y0: Math.min(MY1 - 100, g.hero.y + 1500), land: T * 0.66, hov: T * 0.46, st: 0 };
  state = 'fly'; g.joy = null; g.keys = {}; $('pauseBtn').style.display = 'none'; flyStep(0);
}
function flyStep(dt) {
  const F = fly; if (!F) return; F.t += dt; g.time += dt; const t = F.t, e = q => { q = clamp(q, 0, 1); return q * q * (3 - 2 * q); };
  // comes in from the south, hovers over the yard, then flies off to the east
  F.hy = F.y0 + (F.y1 - F.y0) * e(t / F.hov); const off = Math.max(0, t - F.land - 0.9); F.hx = F.x + off * off * 130; F.alt = 190 + Math.min(120, off * 45); F.ang = -1.571 + 1.571 * e(off / 1.2);
  F.man = clamp((t - F.hov - 0.3) / (F.land - F.hov - 0.3), 0, 1);
  const cy = F.hy + (F.y1 - F.hy) * e(t / F.hov) - 60 * (1 - e((t - F.hov) / 2)); g.cam.x = clamp(F.x - viewW() / 2, MX0, MX1 - viewW()); g.cam.y = clamp(cy - viewHh() * 0.5, MY0, MY1 - viewHh());
  if ((F.chop = (F.chop || 0) - dt) <= 0 && off < 2.5) { F.chop = 0.13; sfx('chop'); }
  if (!F.st && F.man >= 1) { F.st = 1; sfx('hit'); buzz(30); for (let i = 0; i < 14; i++) g.fx.push({ k: 'dust', x: F.x + rand(-40, 40), y: F.y1 + rand(-10, 16), t: 0, life: 0.8 }); }
  for (const q of g.fx) q.t += dt; g.fx = g.fx.filter(q => q.t < q.life);
  if (t >= F.T) flyEnd();
}
function flyEnd() { const F = fly; if (!F) return; fly = null; state = F.back; g.fx = []; if (state === 'play') { $('pauseBtn').style.display = 'block'; g.banner = { text: 'TAKE BACK THE HQ', t: 0, col: '#ffd24a', sub: 'SAVE THE PEOPLE · MAKE IT SAFE · MOVE ON' }; } snapCam(); if (F.done) F.done(); }
function drawFlyWorld() {
  const F = fly; if (!F) return; const h = g.hero;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; const gr = ctx.createRadialGradient(F.hx, F.hy, 10, F.hx, F.hy, 150); gr.addColorStop(0, 'rgba(255,240,190,0.38)'); gr.addColorStop(1, 'rgba(255,240,190,0)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(F.hx, F.hy, 150, 92, 0, 0, 6.283); ctx.fill(); ctx.restore();
  const top = F.hy - F.alt * 0.82 - 20, z = (1 - F.man) * (F.alt * 0.82 - 30);
  if (F.t > F.hov && F.t < F.land + 0.7) { ctx.strokeStyle = '#2a2018'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(F.x, top); ctx.lineTo(F.x, F.y1 - 8); ctx.stroke(); }
  if (F.t > F.hov + 0.3) { ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(F.x, F.y1, 16, 6, 0, 0, 6.283); ctx.fill(); drawChar(CH.commander ? 'commander' : 'hero', F.x, F.y1 - z, 56, 0, F.man < 1 ? 1.57 : -1.57, false, { u: { i: 0 }, gear: 'commander' }); }
  drawVeh('heli', F.hx, F.hy, F.ang, { alt: F.alt, spin: F.t * 30, s: 1.5 });
}
const flySkip = () => ({ x: W - 70, y: 44, w: 104, h: 44 });
function drawFlyText() {
  const F = fly; if (!F) return; ctx.save();
  ctx.fillStyle = '#000'; const bh = 16 + 50 * clamp(F.t * 2, 0, 1); ctx.fillRect(0, 0, W, bh); ctx.fillRect(0, H - 150, W, 150);
  const a = clamp(1 - F.t / 1.2, 0, 1); if (a) { ctx.globalAlpha = a; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  let i = 0, t = F.t; while (i < F.D.length - 1 && t > F.D[i]) { t -= F.D[i]; i++; } const [who, text] = F.S.lines[i];
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillStyle = '#ffd24a'; ctx.font = '900 17px system-ui'; ctx.fillText(F.S.title.toUpperCase(), 20, 44);
  ctx.globalAlpha = clamp(t * 4, 0, 1); ctx.textAlign = 'center'; ctx.font = '700 21px system-ui'; const L = []; let c = ''; for (const w of text.split(' ')) { const q = c ? c + ' ' + w : w; if (c && ctx.measureText(q).width > W - 50) { L.push(c); c = w; } else c = q; } L.push(c);
  const y = H - 78 - (L.length - 1) * 14; if (who) { ctx.font = '900 16px system-ui'; ctx.fillStyle = who === CO_ ? '#ff7a6a' : who === ST_ ? '#ffcc33' : '#3fd0ff'; ctx.fillText(who, W / 2, y - 30); } ctx.font = (who ? '' : 'italic ') + '700 21px system-ui'; ctx.fillStyle = '#fff'; L.forEach((q, k) => ctx.fillText(q, W / 2, y + k * 28)); ctx.globalAlpha = 1;
  const b = flySkip(); ctx.fillStyle = 'rgba(60,70,82,0.95)'; rr(ctx, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 12); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '800 17px system-ui'; ctx.fillText('Skip ▶', b.x, b.y + 1); ctx.restore(); ctx.textBaseline = 'alphabetic';
}
// ---------- story: short scenes that pause the battle; tap moves on, Skip closes; each one plays once ----------
const STORY_ON = !TEST || /[?&]story\b/.test(location.search);
const LT_ = 'Lieutenant', ST_ = 'Sergeant Stone', CO_ = 'Commander', PI_ = 'Pilot (radio)';
const STORY = {
  r1: { title: 'The Last Gate', lines: [[PI_, 'Last Gate, dead ahead. Nobody\'s answered the radio in nine days.'], [CO_, 'Then we take it back. The HQ first.'], [PI_, 'There are people hiding all over this valley. They need somewhere safe.'], [CO_, 'I\'ll find them, and I\'ll make it safe.'], [PI_, 'And then?'], [CO_, 'Then we do the next one.']] },
  lt: { title: 'A Knock at the Gate', lines: [[LT_, 'A shut gate means somebody\'s alive in there. Lieutenant reporting, Commander.'], [CO_, 'I was sent to take this place back. Who\'s left?'], [LT_, 'Me. The rest are hiding out there. One camp can\'t keep them all safe. A chain of bases can.'], [CO_, 'Then we build the chain, one place at a time.'], [LT_, 'We\'ll need soldiers. Build a barracks and I\'ll bring them in.']] },
  squad: { title: 'The Squad', lines: [[LT_, 'Three survivors, Commander. They can hold a rifle.'], [CO_, 'That\'s a squad. Put them on the wall.'], [LT_, 'They\'re sleeping in rubble down in the bunker. Tap the house and fix the Bunk Room. It\'s cheap.'], [LT_, 'I\'ll run them for you, Commander. If you want to give the orders yourself, just tap me.']] },
  stone: { title: 'Sergeant Stone', lines: [[ST_, 'Walls closed, gate shut, soldiers fed. Nobody else out there managed that.'], [CO_, 'And who are you?'], [ST_, 'Sergeant Stone. Last of my company. I\'ve been alone a long time.'], [CO_, 'Not any more. Can you hold this base?'], [ST_, 'Nothing gets past me.'], [LT_, 'Then you\'re third in command, Sergeant. If I go down, you run it.'], [LT_, 'I\'ll call the gates for him and the squad, Commander. Give me the building orders too, and we can open the map.']] },
  r2: { title: 'Dust Desert', lines: [[PI_, 'Dust Desert. The dead run here, Commander.'], [CO_, 'And the people?'], [PI_, 'Trapped beyond the dunes. Walls are their only chance.'], [CO_, 'Then put me down by the HQ. We build fast.']] },
  r3: { title: 'Frozen North', lines: [[PI_, 'Frozen North. The cold didn\'t kill them. It hardened them.'], [CO_, 'What\'s under the ice?'], [PI_, 'A lab. They say it all began there.'], [CO_, 'HQ first. Then the people. Then the lab.']] },
  r4: { title: 'Dead Wasteland', lines: [[PI_, 'This is where the first nest opened. The ground itself is poison.'], [CO_, 'And there are still people down there?'], [PI_, 'A few. Nobody else would come for them.'], [CO_, 'We came. Take us down.']] },
  loop: { title: 'The Call Returns', lines: [[PI_, 'We lost contact again, Commander. The dead are back.'], [CO_, 'And the people?'], [PI_, 'Waiting for you.'], [CO_, 'Same as last time, then. HQ first.']] },
  west: { title: 'West Fields', lines: [[LT_, 'That smoke is coming from the farms. There are people down there.'], [CO_, 'Find them, and bring them home.'], [LT_, 'Follow the green marker. Then hold the place: build a base, or burn the nest.'], [LT_, 'Tap the ☣ counter to plan an attack. I can lead it, or you can.']] },
  drop: { title: 'Something in the Sky', lines: [[LT_, 'Parachute! Somebody out there still drops supplies.'], [CO_, 'Who?'], [LT_, 'No idea. But the squad eats every wave, and that crate is outside the walls. Go and get it.']] },
  east: { title: 'East Ridge', lines: [[LT_, 'Somebody\'s been lighting those fires. They\'re still up there.'], [CO_, 'Then they\'ve waited long enough.'], [LT_, 'From the ridge we\'d see every horde coming, too.']] },
  north: { title: 'North Woods', lines: [[LT_, 'The last squad we sent in never came back. Their families went looking for them.'], [CO_, 'Then we bring the families home.']] },
  far: { title: 'Far North', lines: [[LT_, 'No room for a base out there. Only nests, and one last group of people.'], [CO_, 'Get them out. Then burn it all.']] },
  king: { title: 'The Mutant King', lines: [[LT_, 'Commander... the nest is moving.'], [CO_, 'So that\'s what\'s been calling them. Hold the gate!']] },
  king4: { title: 'The First King', lines: [[LT_, 'That\'s him, Commander. The first King.'], [CO_, 'Then this ends where it began.']] },
};
const STORY_END = ['The valley is free. But another call answers from the desert.', 'The dunes are safe behind your walls. The trail leads north, under the ice.', 'The lab is ash. Its records name one place: where the first nest opened.', 'They called it the last gate. You made it the first.'];
const storyEnd = () => !STORY_ON ? '' : (g.region <= 4 ? STORY_END[g.region - 1] : 'Another King falls. The gate still holds.') + ' ';
let tale = null;
// id: which scene; key: what to remember it by (so it plays once)
function tellStory(id, key = id, again) {
  if (!STORY_ON || tale || !STORY[id] || (g && (g.won || g.over)) || (!again && save.story && save.story[key])) return;
  save.story = Object.assign({}, save.story, { [key]: 1 }); persist();
  tale = { S: STORY[id], i: 0, back: state, at: Date.now() }; state = 'story'; if (g) { g.joy = null; g.keys = {}; }
  drawTale();
}
// a question with two answers in the same box
function askTale(title, text, yes, onYes, onNo) {
  if (tale) return; if (!STORY_ON) { onYes(); return; }
  tale = { S: { title, lines: [[LT_, text]] }, i: 0, back: state, at: Date.now(), ask: { yes, onYes, onNo } }; state = 'story'; g.joy = null; g.keys = {}; drawTale();
}
function answerTale(yes) { if (!tale || !tale.ask || Date.now() - tale.at < 500) return; const a = tale.ask; tale.ask = null; endTale(); (yes ? a.onYes : a.onNo)(); }
// every new region starts with the flight in (once; the Story button on the menu plays it again)
const storyRegion = again => {
  const r = (g && g.region) || 1, key = 'r' + (r <= 4 ? mapNo() + 1 : r); if (!STORY_ON || tale || fly || (!again && save.story && save.story[key])) return;
  save.story = Object.assign({}, save.story, { [key]: 1 }); persist(); const back = state; if (back === 'menu') { newGame(); show(null); }
  flyIn(r <= 4 ? key : 'loop', back, back === 'menu' ? () => { newGame(); show('menu'); menuBest(); } : null);
};
function drawTale() {
  let el = $('story');
  if (!el) {
    el = document.createElement('div'); el.id = 'story';
    el.style.cssText = 'position:fixed;inset:0;z-index:9;display:none;flex-direction:column;align-items:center;justify-content:flex-end;padding:16px 16px max(28px,env(safe-area-inset-bottom));background:linear-gradient(rgba(8,10,14,.35),rgba(8,10,14,.88));cursor:pointer';
    el.innerHTML = '<div style="width:100%;max-width:440px;background:#11161c;border:2px solid #ffcc33;border-radius:16px;padding:16px 18px;text-align:left;box-shadow:0 10px 30px rgba(0,0,0,.6)"><div id="stTitle" style="color:#ffcc33;font-weight:900;font-size:14px;letter-spacing:1px;text-transform:uppercase"></div><div id="stWho" style="font-weight:800;font-size:15px;margin-top:10px"></div><div id="stText" style="font-size:19px;line-height:1.4;margin-top:4px;min-height:80px;color:#eef2f5"></div><div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px"><button id="stSkip" style="border:0;border-radius:10px;background:#36414d;color:#eef2f5;font-weight:700;font-size:15px;padding:11px 18px;min-height:44px">Skip</button><span id="stMore" style="color:#9aa6b2;font-size:14px">Tap to continue</span><button id="stYes" style="display:none;border:0;border-radius:10px;background:#4cd964;color:#081016;font-weight:800;font-size:16px;padding:11px 22px;min-height:44px">Open it</button></div></div>';
    document.body.appendChild(el);
    el.addEventListener('click', () => { if (tale && Date.now() - tale.at > 350) nextTale(); });
    $('stSkip').addEventListener('click', e => { e.stopPropagation(); if (tale && tale.ask) answerTale(false); else endTale(); });
    $('stYes').addEventListener('click', e => { e.stopPropagation(); answerTale(true); });
  }
  const [who, text] = tale.S.lines[tale.i], ask = tale.ask;
  $('stSkip').textContent = ask ? 'Not yet' : 'Skip'; $('stMore').style.display = ask ? 'none' : ''; $('stYes').style.display = ask ? '' : 'none'; if (ask) $('stYes').textContent = ask.yes;
  el.style.display = 'flex'; $('stTitle').textContent = tale.S.title;
  $('stWho').textContent = who; $('stWho').style.display = who ? '' : 'none'; $('stWho').style.color = who === CO_ ? '#ff7a6a' : who === ST_ ? '#ffcc33' : '#3fd0ff';
  $('stText').textContent = text; $('stText').style.fontStyle = who ? 'normal' : 'italic';
}
function nextTale() { if (!tale || tale.ask) return; tale.at = Date.now(); if (++tale.i >= tale.S.lines.length) endTale(); else drawTale(); }
function endTale() { if (!tale) return; const f = tale.after; state = tale.back; tale = null; $('story').style.display = 'none'; if (f) f(); }
window.addEventListener('keydown', e => { if (fly && !e.repeat && (e.key === 'Escape' || e.key === 'Enter')) { flyEnd(); return; } if (tale && !e.repeat) { const y = e.key === 'Enter' || e.key === ' '; if (y) e.preventDefault(); if (tale.ask) { if (y || e.key === 'Escape') answerTale(y); } else if (e.key === 'Escape') endTale(); else if (y) nextTale(); } });
{ const b = document.createElement('button'); b.className = 'btn alt'; b.id = 'storyBtn'; b.style.minWidth = '140px'; b.textContent = 'Story'; b.onclick = () => { save.story = {}; storyRegion(true); }; if (STORY_ON) $('helpBtn').after(b); }

// starting over: from the very beginning (Region 1, no upgrades, the whole story again), or just this region
let freshBack = 'menu';
function freshStart() { openMaps(); }
function startMap(m) { save.map = m; save.region = 1; save.perks = {}; save.shelter = {}; save.story = {}; persist(); play(); }
function askFresh(back) {
  const D = runInfo(), r = save.region || 1, w = back === 'pause' && g ? g.wave : D ? D.wave : 0;
  if (back === 'menu' && !D && r === 1) { openMaps(); return; }
  freshBack = back;
  $('freshText').textContent = (w ? 'Your game on wave ' + w + ' will be replaced. ' : '') + (r > 1 ? 'From the beginning lets you pick a map again, without your perks and shelter upgrades.' : 'You start again at wave 1, on any map you like.');
  $('regionBtn').style.display = r > 1 ? '' : 'none'; $('regionBtn').textContent = 'Restart ' + THEMES[save.map == null ? (r - 1) % 4 : save.map].name + ', keep upgrades'; show('fresh');
}
// ---------- choose a map ----------
const MAP_TXT = [['Farms, crossroads and woods. The place to learn.', 'EASY'], ['Wide fort on open sand. Long straight roads, and the dead run.', 'HARD'], ['A tall citadel between frozen lakes. Winding passes, tougher zombies.', 'HARD'], ['A ruined yard ringed by craters and toxic pools. Exploders and spitters.', 'VERY HARD']];
function mapPic(c, i) {
  const L = LAYOUTS[i], T = THEMES[i], w = c.width, h = c.height, x = c.getContext('2d'), k = w / 4000, X = v => w / 2 + (v - 900) * k, Y = v => h / 2 + (v - 1480) * k; x.fillStyle = T.grass; x.fillRect(0, 0, w, h);
  const R = rng(5 + i); for (let j = 0; j < 90; j++) { x.fillStyle = [['#3d6a2a', '#6f9a44'], ['#a8854c', '#e0c48a'], ['#ffffff', '#9cc8e2'], ['#3a2f27', '#86b82a']][i][j % 3 ? 0 : 1]; x.globalAlpha = 0.75; x.beginPath(); x.ellipse(R() * w, R() * h, 2 + R() * 5, 1.5 + R() * 3, 0, 0, 7); x.fill(); } x.globalAlpha = 1;
  x.lineJoin = x.lineCap = 'round'; for (const [lw, col] of [[7, T.road[1]], [4, T.road[2]]]) for (const e of L.roads) { x.strokeStyle = col; x.lineWidth = lw; x.beginPath(); e.pts.forEach(([a, b], j) => j ? x.lineTo(X(a), Y(b)) : x.moveTo(X(a), Y(b))); x.stroke(); }
  const B = (a0, b0, a1, b1, f, st) => { x.fillStyle = f; x.fillRect(X(a0), Y(b0), (a1 - a0) * k, (b1 - b0) * k); x.strokeStyle = st; x.lineWidth = 2; x.strokeRect(X(a0), Y(b0), (a1 - a0) * k, (b1 - b0) * k); };
  for (const id of ['west', 'east', 'north']) { const [a, b] = (L.sites || {})[id] || SITE_SPOTS[id][0]; x.setLineDash([4, 3]); B(a - 320, b - 240, a + 320, b + 240, 'rgba(255,210,74,0.25)', '#ffd24a'); x.setLineDash([]); }
  B(L.x0, 1680, L.x1, L.y1, T.floor || '#9aa0a6', '#1c222a'); x.fillStyle = '#ff5a4a'; x.beginPath(); x.arc(X(900), Y(1950), 4, 0, 7); x.fill();
}
function openMaps() {
  const box = $('mapCards'); box.textContent = '';
  THEMES.forEach((T, i) => {
    const b = document.createElement('button'), c = document.createElement('canvas'), d = document.createElement('div'); b.className = 'mapcard'; b.id = 'map' + i; c.width = 320; c.height = 280; mapPic(c, i);
    const add = (cls, t) => { const e = document.createElement('div'); e.className = cls; e.textContent = t; d.appendChild(e); }, best = (save.bests || {})[i];
    add('mn', T.name); add('mb', '🏰 ' + LAYOUTS[i].base + '  ·  ' + MAP_TXT[i][1]); add('mt', MAP_TXT[i][0]); if (best) add('ms', 'Best: wave ' + best); b.append(c, d); b.onclick = () => startMap(i); box.appendChild(b);
  });
  show('maps');
}
$('mapsBack').onclick = () => { show(state === 'pause' ? 'pause' : 'menu'); if (state !== 'pause') menuBest(); };
const keepBest = () => { const m = mapNo(); save.bests = Object.assign({}, save.bests, { [m]: Math.max((save.bests || {})[m] || 0, g.wave) }); };
$('freshBtn').onclick = freshStart; $('regionBtn').onclick = play; $('freshBackBtn').onclick = () => { show(freshBack); if (freshBack === 'menu') menuBest(); };
$('playBtn').onclick = () => askFresh('menu');
function contLabel() { const D = runInfo(), b = $('contBtn'); if (!b) return; b.style.display = D ? '' : 'none'; if (D) b.textContent = '▶ Continue · ' + (D.region > 1 ? 'Region ' + D.region + ' · ' : '') + 'Wave ' + D.wave; }
if ($('contBtn')) $('contBtn').onclick = () => { audioInit(); if (!loadRun()) { contLabel(); return; } state = 'play'; show(null); $('pauseBtn').style.display = 'block'; };
contLabel();
$('helpBtn').onclick = () => show('help');
$('helpBack').onclick = () => show('menu');
$('soundBtn').onclick = () => { save.sound = !save.sound; persist(); soundLabel(); };
$('pauseBtn').onclick = pause;
$('resumeBtn').onclick = resume;
$('restartBtn').onclick = () => askFresh('pause');
$('quitBtn').onclick = () => { saveRun(); state = 'menu'; newGame(); show('menu'); menuBest(); };
$('retryBtn').onclick = play;
$('travelBtn').onclick = () => { save.region = g.region + 1; save.map = (mapNo() + 1) % 4; save.shelter = Object.assign({}, g.shelter); save.perks = Object.assign({}, g.perks || {}); persist(); play(); };
$('keepBtn').onclick = () => { state = 'play'; show(null); };
$('winMenuBtn').onclick = () => { state = 'menu'; newGame(); show('menu'); menuBest(); };
$('loseMenuBtn').onclick = () => { state = 'menu'; newGame(); show('menu'); menuBest(); };
function menuBest() { contLabel(); $('bestText').textContent = (save.region > 1 ? 'Region ' + save.region + ' · ' : '') + (save.best ? 'Best: wave ' + save.best : ''); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ---------- loop ----------
let last = 0;
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
  if (g) {
    if (state === 'play' && g.pick) { g.time += dt; pickCam(dt); }
    else if (state === 'play' && g.dig) { g.time += dt; digCam(dt); }
    else if (state === 'play' && (g.heliAim || g.carAim || g.fortMenu || g.ordAim || g.squadMenu || g.unitMenu || g.missMenu || g.nestAim)) update(dt * 0.25);   // slow motion while you pick where the gunship or car goes
    else if (state === 'play') { update(dt); if (g.fast) update(dt); }
    else if (state === 'fly') flyStep(dt);
    else if (state === 'shelter' || state === 'perk') g.time += dt;
    else if (state === 'menu') { g.time += dt; g.cam.x = HQ.x - viewW() / 2 + Math.sin(g.time * 0.15) * 160; g.cam.y = clamp(C.y0 - viewHh() * 0.55, MY0, MY1 - viewHh()); }
  }
  // one bad picture must never freeze the game
  try { render(); } catch (e) { if (TEST || !frame.warned) console.error('draw failed', e && e.stack || e); frame.warned = true; }
  requestAnimationFrame(frame);
}

layout(); soundLabel(); menuBest();
newGame();
loadAll().then(() => {
  buildBackground();
  for (const k of ['splat', 'splat2']) if (IMG[k]) IMG[k] = tinted(IMG[k], '#4a2a12', 0.85);
  requestAnimationFrame(frame);
});

// read-only view of the game for the 3D renderer (render3d.js)
window.GAME = {
  get g() { return g; }, get bg() { return bg; }, get scenery() { return scenery; }, get sceneryVer() { return sceneryVer; }, get theme() { return theme(); }, get state() { return state; }, get H() { return H; },
  UNITS, uKeys, HEADS, get ZOOM() { return ZOOM; }, W, MX0, MY0, MX1, MY1, C, HQ, GATES, SECTIONS, BARRELS, TOWER, secLive, gateUp, linkOpen, obOf, shelterCount, nests,
};
if (TEST) window.__lg = {
  get g() { return g; }, newGame, update, startWave, spawnZombie, killZombie, currentPads, complete, STEPS, GUNS, HQ, C,
  get bg() { return bg; }, airstrike, ROOMS, restoreRoom, openShelter, applyPerk, PERKS, perk, pickType, placeFort, FORTS, addOrder, planArea, cancelOrders, nestDown, spawnKing, carTap, carGo, carAimStart, placeOutpost, upgradeOutpost, planLink, buildLink, zoneAt, navTo, roomLvl, obValid, obBox, carryPlace, carryCancel, pickTower, towerSpotOk, nearTower, carryValid, closeShelter, get state() { return state; }, SPOTS, EDGES, randomPath, liveEdges,
  openPick, pickTap, linkBase, pickBtns, safeAt, EDGES, packRun, saveRun, loadRun, runInfo, mapTap, miniBox, bigBox, netMul, refreshNet, tellStory, nextTale, endTale, get fly() { return fly; }, flyEnd, mission, isSafe, folkIn, addFolk, nextArea, areaHint, ltArrive, updateArrivals, updateNests, nestLvl, spawnNests, links, linkFrom, linkRoutes, joinBase, netGroups, netCount, allJoined, canLink, foundBase, upgradeOutpost, tryMerge, navTo, zoneAt, supportSpot, obValid, obBox, GATES, updateDay, clockGoal, hourOf, isNightWave, LAYOUTS, THEMES, applyMap, mapNo, startMap, openMaps, coinPile, hurtZombie, SPOTS, STEPS, POSTS, distToPath, SITES, BASE_W, BASE_H, NODES, reaches, ENTRANCES, ENT_NAME, openDig, digBtns, digCost, linkDoors, trees: () => scenery, view: () => [viewW(), viewHh()], collideWalls, raiseWall, openPick, braceJob, wallMax, SECTIONS, linkParam, linkPoint, walkTo, linkPow, fortNodes, stoneOf, get FN() { return FN; }, SEC, get tale() { return tale; }, get nestKills() { return g.nestKills || 0; }, nests,  heliTap, heliBtn, get heli() { return g.heli; }, carTap, carBuy, carBtn, get car() { return g.car; }, get bcars() { return g.bcars; }, carHome, heliPad,  infectionTurn,  foundBase, SITES, tryMerge, mergeTarget, placeOutpost, fwdOf, baseHQ, liveBases, distToPath, AREAS, unlockArea,
  sup, supUse, supplyDrop, startOp, endOp, UNITS, missRows, missBtn, missPill, empFire, nearestNest, fitMen, hotSpot, basicsDone, setUnitOrder, restoreRoomFree(id, l) { g.shelter[id] = l; }, card, stars, setRole, setOrder, ltRoles, rosterMen, rosterLayout, squadRoomBtn, shelterLayout, squadBtn, get shSquad() { return shSquad; }, stoneBtn, BASICS, basicsLeft, stoneOf, loadRun, areaHint, get shTab() { return shTab; }, set shTab(v) { shTab = v; },
  play, step(sec) { for (let t = 0; t < sec; t += 1 / 30) update(1 / 30); },
};
})();
