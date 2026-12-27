/* Last Gate Defender — army vehicles, built from simple solids. Front faces +x, up is +y, 1 unit = 1 game pixel.
   VEH.make(kind) gives { parts: { name: Group } } ; parts turn around their own origin. */
(() => {
'use strict';
const T = window.THREE; if (!T) return;
const C = { ol: '#6f7a48', od: '#59633a', ol2: '#7f8a55', tan: '#b59f70', st: '#5a5e62', sd: '#33363a', rb: '#24231f', gl: '#2f4a58', br: '#6a4e30', wt: '#d9d4c0', am: '#ffb648', rd: '#a83a2a', cv: '#8a7f5a' };
// paint: worn army paint with darker camouflage patches; a flat white texture area is not needed because metal uses its own material
function camo() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 256, 256);
  const blob = (col, n, a, b) => { x.fillStyle = col; for (let i = 0; i < n; i++) { const X = r() * 256, Y = r() * 256, R = a + r() * b, k = 7, pts = []; for (let j = 0; j < k; j++) { const q = j / k * 6.283, d = R * (0.6 + r() * 0.7); pts.push([Math.cos(q) * d * 1.5, Math.sin(q) * d]); } for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { x.beginPath(); pts.forEach(([u, v], j) => { const w = pts[(j + 1) % k], mx = X + ox + (u + w[0]) / 2, my = Y + oy + (v + w[1]) / 2; j ? x.quadraticCurveTo(X + ox + u, Y + oy + v, mx, my) : x.moveTo(mx, my); }); x.closePath(); x.fill(); } } };
  blob('#a9ac93', 13, 16, 22); blob('#7f836c', 8, 10, 16);
  for (let i = 0; i < 260; i++) { x.fillStyle = r() < 0.6 ? 'rgba(40,34,20,0.10)' : 'rgba(255,255,240,0.16)'; x.fillRect(r() * 256, r() * 256, 1 + r() * 7, 1 + r() * 2); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t;
}
let MP, MM, ML;
function mats() { if (MP) return; MP = new T.MeshLambertMaterial({ vertexColors: true, map: camo() }); MM = new T.MeshLambertMaterial({ vertexColors: true }); ML = new T.MeshBasicMaterial({ vertexColors: true }); }
class Kit {
  constructor() { this.b = { p: [], m: [], l: [] }; }
  // layer: p painted, m bare metal and rubber, l glowing
  put(geo, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, l = 'p') {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1)));
    this.b[l].push([g, new T.Color(c)]); return this;
  }
  // chamfered block, centred on x,z, standing on y
  box(c, lx, ly, lz, x = 0, y = 0, z = 0, ch = 1.2, l = 'p', rz = 0, ry = 0) { const h = lx / 2, k = Math.min(ch, lx / 3, ly / 3, lz / 3); return this.prof(c, [[-h + k, 0], [h - k, 0], [h, k], [h, ly - k], [h - k, ly], [-h + k, ly], [-h, ly - k], [-h, k]], lz, x, y, z, k, l, rz, ry); }
  // side profile (x,y points) pushed out to a width along z
  prof(c, pts, w, x = 0, y = 0, z = 0, bv = 1.4, l = 'p', rz = 0, ry = 0) { const s = new T.Shape(); pts.forEach(([a, b], i) => i ? s.lineTo(a, b) : s.moveTo(a, b)); s.closePath(); const b = Math.min(bv, w / 3), g = new T.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b * 0.7, bevelOffset: -b * 0.7, bevelSegments: 1, steps: 1, curveSegments: 6 }); g.translate(0, 0, -w / 2 + b); return this.put(g, c, x, y, z, 0, ry, rz, l); }
  // cylinder along an axis
  cyl(c, r, len, x, y, z, ax = 'y', l = 'm', r2 = r, n = 14, rz = 0) { const g = new T.CylinderGeometry(r2, r, len, n); if (ax === 'x') g.rotateZ(-Math.PI / 2); if (ax === 'z') g.rotateX(Math.PI / 2); return this.put(g, c, x, y, z, 0, 0, rz, l); }
  ball(c, r, x, y, z, l = 'm', sy = 1, sx = 1) { const g = new T.SphereGeometry(r, 14, 10); g.scale(sx, sy, 1); return this.put(g, c, x, y, z, 0, 0, 0, l); }
  star(x, y, z, r, side) { const s = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, q = i % 2 ? r * 0.4 : r; i ? s.lineTo(Math.cos(a) * q, Math.sin(a) * q) : s.moveTo(Math.cos(a) * q, Math.sin(a) * q); } s.closePath(); const g = new T.ShapeGeometry(s); if (side === 'up') g.rotateX(-Math.PI / 2); else if (side < 0) g.rotateY(Math.PI); return this.put(g, C.wt, x, y, z, 0, 0, 0, 'm'); }
  wheel(x, y, z, r, w) { const o = z > 0 ? 1 : -1; this.cyl(C.rb, r, w, x, y, z, 'z', 'm', r, 18); this.cyl('#3a3833', r * 0.86, w + 0.8, x, y, z, 'z', 'm', r * 0.86, 18); this.cyl(C.od, r * 0.56, w + 1.6, x, y, z, 'z', 'm', r * 0.56, 12); this.cyl(C.sd, r * 0.2, w + 3, x, y, z, 'z', 'm', r * 0.2, 8); return this; }
  // caterpillar track: belt, links, road wheels, skirt
  track(L, h, w, z, n) {
    const r = h / 2, p = [], N = 7, a = L / 2 - r; for (let i = 0; i <= N; i++) { const q = -Math.PI / 2 + Math.PI * i / N; p.push([a + 6 + Math.cos(q) * r, r + Math.sin(q) * r + (i > 1 ? 0 : 0)]); } for (let i = 0; i <= N; i++) { const q = Math.PI / 2 + Math.PI * i / N; p.push([-a - 6 + Math.cos(q) * r, r + Math.sin(q) * r]); }
    this.prof(C.rb, p, w, 0, 0, z, 0.8, 'm'); const o = z > 0 ? 1 : -1;
    for (let i = 0; i < 17; i++) { const x = -a - 4 + (2 * a + 8) * i / 16; this.box('#3b3a35', 4, 1.6, w + 1, x, h - 0.4, z, 0.3, 'm'); }
    for (let i = 0; i < 3; i++) for (const e of [1, -1]) { const q = -0.7 + i * 0.7; this.put(new T.BoxGeometry(1.8, 4, w + 1), '#3b3a35', e * (a + 6 + Math.cos(q) * r), r + Math.sin(q) * r, z, 0, 0, e * q, 'm'); }
    for (let i = 0; i < n; i++) { const x = -a + 2 * a * i / (n - 1), R = h * 0.36; this.cyl(C.od, R, w + 2, x, R + 2.4, z, 'z', 'm', R, 14); this.cyl(C.sd, R * 0.4, w + 3.4, x, R + 2.4, z, 'z', 'm', R * 0.4, 8); }
    return this;
  }
  mg(x, y, z, l = 26) { this.box(C.sd, 13, 5, 4.5, x, y, z, 0.6, 'm'); this.cyl(C.sd, 1.3, l, x + 6 + l / 2, y + 3, z, 'x'); this.cyl(C.sd, 2, 5, x + 6 + l, y + 3, z, 'x'); this.box('#4a4f2c', 6, 6, 5, x - 1, y - 1, z + 5, 0.5, 'm'); return this; }
  lamp(x, y, z, r = 2.6) { this.cyl(C.sd, r + 0.9, 3, x, y, z, 'x'); return this.cyl('#ffe9a8', r, 3.6, x + 0.4, y, z, 'x', 'l'); }
  group() {
    mats(); const G = new T.Group();
    let lo = 1e9, hi = -1e9; for (const k in this.b) for (const [g] of this.b[k]) { g.computeBoundingBox(); lo = Math.min(lo, g.boundingBox.min.y); hi = Math.max(hi, g.boundingBox.max.y); }
    for (const k in this.b) { const L = this.b[k]; if (!L.length) continue; const n = L.reduce((s, q) => s + q[0].attributes.position.count, 0), P = new Float32Array(n * 3), N = new Float32Array(n * 3), K = new Float32Array(n * 3), U = new Float32Array(n * 2); let o = 0;
      L.forEach(([g, c], gi) => { const p = g.attributes.position, m = g.attributes.normal, v = 1 + ((gi * 37) % 11 - 5) * 0.012; for (let i = 0; i < p.count; i++, o++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), a = Math.abs(m.getX(i)), b = Math.abs(m.getY(i)), d = Math.abs(m.getZ(i)); P.set([X, Y, Z], o * 3); N.set([m.getX(i), m.getY(i), m.getZ(i)], o * 3);
        // darker and dustier towards the ground
        const f = k === 'l' ? 1 : v * (0.74 + 0.26 * Math.min(1, (Y - lo) / Math.max(1, (hi - lo) * 0.7))); K.set([c.r * f, c.g * f, c.b * f], o * 3);
        U.set(b >= a && b >= d ? [X / 90, Z / 90] : d >= a ? [X / 90, Y / 90] : [Z / 90, Y / 90], o * 2); } });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('color', new T.BufferAttribute(K, 3)); g.setAttribute('uv', new T.BufferAttribute(U, 2));
      const m = new T.Mesh(g, k === 'p' ? MP : k === 'm' ? MM : ML); m.castShadow = k !== 'l'; m.receiveShadow = true; G.add(m); }
    return G;
  }
}
const at = (g, x, y, z = 0) => { g.position.set(x, y, z); g.userData.home = [x, y, z]; return g; };
const K = () => new Kit();
const KINDS = {
  tank() {
    const b = K(); for (const s of [1, -1]) { b.track(126, 25, 18, s * 30, 6); b.prof(C.ol, [[-66, 0], [66, 0], [70, -5], [70, -7], [-70, -7], [-70, -4]], 21, 0, 32, s * 31, 0.8); b.prof(C.od, [[-54, 0], [52, 0], [46, -9], [-48, -9]], 2.4, 0, 27, s * 41, 0.5); b.star(-10, 21.4, s * 42.4, 4.6, s); }
    b.prof(C.ol, [[-62, 12], [-66, 24], [-60, 37], [32, 37], [62, 25], [54, 11]], 44); b.box(C.od, 30, 3, 34, -42, 37, 0); for (let i = 0; i < 5; i++) b.box(C.sd, 3, 1.2, 28, -52 + i * 5, 40, 0, 0.3, 'm');
    for (const s of [1, -1]) { b.cyl(C.sd, 3, 16, -60, 33, s * 16, 'x'); b.lamp(58, 30, s * 25); b.box(C.cv, 20, 7, 10, -38, 32, s * 32, 1.6, 'm'); b.box(C.br, 34, 3, 3, 12, 32.5, s * 33, 0.6, 'm'); } b.cyl(C.od, 6.4, 3, 34, 37, 10, 'y', 'p');
    const t = K(); t.cyl(C.sd, 20, 4, 0, 1, 0); t.prof(C.ol, [[-30, 3], [-33, 11], [-26, 23], [12, 23], [30, 12], [27, 3]], 46, 0, 0, 0, 5); t.prof(C.ol2, [[-24, 0], [-20, 3], [8, 3], [13, 0]], 34, 0, 23, 0, 1.5); t.box(C.od, 12, 15, 20, 30, 5, 0, 3);
    t.cyl(C.ol, 4.2, 52, 60, 12.5, 0, 'x', 'p', 3.4); t.cyl(C.sd, 5.6, 11, 90, 12.5, 0, 'x'); t.cyl(C.od, 5, 12, 58, 12.5, 0, 'x', 'p'); t.cyl(C.rb, 2.6, 11.6, 90.4, 12.5, 0, 'x');
    t.cyl(C.od, 8, 5, -8, 27, 10, 'y', 'p', 7.4); t.cyl(C.sd, 5, 1.6, -8, 30, 10); t.mg(-4, 31, 10, 20); t.box(C.cv, 13, 9, 36, -36, 7, 0, 2, 'm'); t.box(C.br, 14.5, 2, 37, -36, 11, 0, 0.4, 'm'); t.cyl(C.sd, 0.5, 44, -22, 45, -16); for (const s of [1, -1]) { t.star(-6, 13, s * 23.3, 5.6, s); for (let i = 0; i < 3; i++) t.cyl(C.sd, 1.9, 8, 16 - i * 5, 17, s * 23, 'z'); }
    return { body: at(b.group(), 0, 0), gun: at(t.group(), -4, 37) };
  },
  apc() {
    const b = K(); for (const s of [1, -1]) { for (const x of [-46, -17, 15, 45]) b.wheel(x, 13, s * 29, 13, 12); b.prof(C.od, [[-64, 0], [62, 0], [56, 5], [-60, 5]], 9, 0, 26, s * 30, 1); b.star(-22, 41, s * 30.2, 6, s); for (const x of [-42, -4, 14]) b.box(C.gl, 9, 4, 1.4, x, 47, s * 29.4, 0.3, 'm'); b.lamp(66, 29, s * 19); b.box(C.cv, 26, 7, 8, -40, 56, s * 18, 2, 'm'); }
    b.prof(C.ol, [[-62, 15], [-68, 30], [-62, 57], [28, 57], [50, 44], [70, 32], [62, 14]], 48, 0, 0, 0, 2); b.prof(C.ol, [[-64, 29], [-61, 53], [26, 53], [48, 41], [66, 30]], 58, 0, 0, 0, 5); b.box(C.sd, 4, 5, 56, 70, 17, 0, 1, 'm'); for (const s of [1, -1]) b.put(new T.BoxGeometry(12, 1.6, 15), C.gl, 40, 51.6, s * 11, 0, 0, -0.55, 'm');
    b.box(C.od, 14, 2.4, 14, 14, 57, 12, 0.8); b.box(C.od, 14, 2.4, 14, 14, 57, -12, 0.8); b.box(C.sd, 2, 24, 30, -67, 22, 0, 0.5, 'm'); b.wheel(-52, 62, 0, 9, 7); b.cyl(C.sd, 0.5, 40, -56, 74, 20); b.box(C.sd, 9, 1.4, 20, -2, 57.4, 0, 0.3, 'm');
    const t = K(); t.cyl(C.sd, 13, 3, 0, 1, 0); t.prof(C.ol, [[-15, 2], [-17, 7], [-11, 15], [6, 15], [15, 8], [13, 2]], 25, 0, 0, 0, 3); t.cyl(C.sd, 2.3, 32, 28, 9, 0, 'x'); t.cyl(C.sd, 3.3, 7, 44, 9, 0, 'x'); t.box(C.od, 7, 7, 8, 14, 5.4, 0, 1); t.box(C.sd, 5, 4, 6, 2, 15, -6, 0.6, 'm'); t.cyl(C.od, 5, 2.4, -6, 16, 5, 'y', 'p');
    return { body: at(b.group(), 0, 0), gun: at(t.group(), -16, 57) };
  },
  art() {
    const b = K(); for (const s of [1, -1]) { b.track(118, 23, 17, s * 28, 6); b.prof(C.ol, [[-62, 0], [62, 0], [66, -5], [-66, -5]], 19, 0, 30, s * 29, 0.8); b.lamp(57, 29, s * 23); b.box(C.sd, 5, 26, 7, -68, 3, s * 15, 1, 'm', 0.45); b.box(C.cv, 18, 7, 9, 30, 31, s * 30, 1.6, 'm'); b.star(6, 19, s * 37.6, 4.4, s); }
    b.prof(C.ol, [[-58, 11], [-62, 28], [18, 30], [24, 40], [48, 38], [62, 24], [52, 10]], 42); b.box(C.sd, 9, 5, 1.2, 38, 32, 21.2, 0.3, 'm'); b.box(C.sd, 9, 5, 1.2, 38, 32, -21.2, 0.3, 'm'); b.box(C.sd, 42, 1.4, 34, -34, 29, 0, 0.3, 'm'); for (const z of [-11, -4, 3, 10]) b.cyl(C.tan, 2.6, 16, -52, 33, z, 'x', 'm', 1.6);
    const t = K(); t.cyl(C.sd, 15, 5, 0, 2, 0); for (const s of [1, -1]) t.prof(C.ol, [[-16, 0], [-10, 26], [6, 30], [14, 0]], 5, 0, 3, s * 13, 1); t.prof(C.ol2, [[0, 0], [-7, 32], [-4, 32], [4, 0]], 44, 16, 4, 0, 1.2);
    const e = 0.62, d = (l, o) => [Math.cos(e) * l - Math.sin(e) * o, 24 + Math.sin(e) * l + Math.cos(e) * o]; let q = d(-8, 0); t.box(C.sd, 26, 13, 13, q[0], q[1] - 6, 0, 1.4, 'm', e); q = d(46, 0); t.cyl(C.ol, 5.2, 88, q[0], q[1], 0, 'x', 'p', 3.8, 14, e); q = d(94, 0); t.cyl(C.sd, 6.6, 12, q[0], q[1], 0, 'x', 'm', 6.6, 14, e); q = d(26, 8); t.cyl(C.st, 2.8, 46, q[0], q[1], 0, 'x', 'm', 2.8, 10, e); q = d(26, -8); t.cyl(C.st, 2.8, 46, q[0], q[1], 0, 'x', 'm', 2.8, 10, e); q = d(101, 0); t.cyl(C.rb, 3, 1, q[0], q[1], 0, 'x', 'm', 3, 12, e);
    return { body: at(b.group(), 0, 0), gun: at(t.group(), -20, 29) };
  },
  jeep() {
    const b = K(); for (const s of [1, -1]) { for (const x of [-27, 28]) b.wheel(x, 10.5, s * 19, 10.5, 9); b.prof(C.od, [[-13, 0], [-9, 7], [9, 7], [13, 0], [10, 0], [7, 4], [-7, 4], [-10, 0]], 11, 28, 18, s * 19, 0.6); b.prof(C.od, [[-13, 0], [-9, 7], [9, 7], [13, 0], [10, 0], [7, 4], [-7, 4], [-10, 0]], 11, -27, 18, s * 19, 0.6); b.lamp(44, 24, s * 10, 2.8); b.box(C.sd, 24, 3, 4, 0, 11, s * 20, 0.6, 'm'); b.star(-3, 22, s * 16.9, 4.4, s); b.box(C.tan, 9, 4, 11, -1, 22, s * 8, 1, 'm'); b.box(C.tan, 3, 12, 11, -7, 23, s * 8, 1, 'm', 0.15); }
    b.prof(C.ol, [[-42, 11], [-43, 29], [-39, 31], [-14, 31], [-11, 20], [7, 20], [11, 31], [40, 28], [44, 25], [44, 11]], 33, 0, 0, 0, 1.6); b.box(C.od, 26, 1.6, 26, 26, 29.4, 0, 0.5, 'p', -0.1); for (let i = 0; i < 5; i++) b.box(C.sd, 1.6, 9, 2, 44.4, 15, -8 + i * 4, 0.2, 'm'); b.box(C.sd, 4, 4, 40, 47, 11, 0, 0.8, 'm'); b.box(C.sd, 4, 4, 38, -45, 12, 0, 0.8, 'm');
    for (const z of [-15.5, 15.5]) b.box(C.sd, 1.8, 17, 1.8, 11, 30, z, 0.3, 'm', 0.2); b.box(C.sd, 1.8, 1.8, 32, 7.8, 46, 0, 0.3, 'm'); b.put(new T.BoxGeometry(0.8, 14, 29), '#8fb4bd', 9.4, 39, 0, 0, 0, 0.2, 'm'); b.cyl(C.sd, 5.4, 1.2, 7, 29, 8, 'x'); b.cyl(C.rb, 9, 7, -49, 24, 0, 'x', 'm', 9, 16); b.cyl(C.od, 4.6, 8, -49.6, 24, 0, 'x', 'm', 4.6, 10); b.box('#5c3a24', 9, 11, 6, -40, 31, 11, 1, 'm'); b.cyl(C.sd, 0.4, 34, -40, 46, -14); b.cyl(C.sd, 2, 20, -24, 34, 0);
    const t = K(); t.box(C.sd, 5, 5, 6, 0, 0, 0, 0.6, 'm'); t.mg(-3, 4, 0, 26); t.prof(C.ol2, [[0, 0], [-2, 15], [0, 15], [2, 0]], 19, 9, 1, 0, 0.5);
    return { body: at(b.group(), 0, 0), gun: at(t.group(), -24, 43) };
  },
  mech() {
    const leg = s => { const k = K(); k.cyl(C.sd, 9, 13, 0, 0, 0, 'z'); k.prof(C.ol, [[-10, 6], [8, 8], [18, -20], [6, -28], [-4, -24]], 14, 0, 0, s * 3, 2); k.cyl(C.sd, 7.4, 17, 11, -25, s * 3, 'z'); k.prof(C.od, [[4, -22], [18, -26], [6, -56], [-6, -56], [-6, -44]], 12, 0, 0, s * 3, 1.6); k.cyl(C.st, 2.4, 26, 12, -40, s * 10, 'y', 'm', 2.4, 8, -0.35); k.cyl(C.sd, 6, 15, 0, -57, s * 3, 'z'); k.prof(C.ol, [[-16, 0], [22, 0], [20, 5], [4, 11], [-8, 11], [-18, 5]], 22, 0, -68, s * 3, 1.6); for (const z of [-6, 6]) k.box(C.sd, 9, 4, 7, 22, -68, s * 3 + z, 0.8, 'm'); return k.group(); };
    const t = K(); t.box(C.sd, 26, 11, 32, 0, -5, 0, 2, 'm'); t.cyl(C.sd, 12, 7, 0, 8, 0); t.prof(C.ol, [[-22, 10], [-27, 26], [-22, 50], [6, 54], [24, 42], [28, 26], [18, 10]], 42, 0, 0, 0, 5); t.prof(C.ol2, [[-14, 54], [-10, 62], [6, 61], [12, 52]], 24, 0, 0, 0, 2); t.put(new T.BoxGeometry(2, 9, 24), C.am, 23.4, 44, 0, 0, 0, 0.72, 'l'); t.box(C.sd, 3, 2, 26, 26, 38, 0, 0.4, 'm'); t.box(C.sd, 15, 26, 28, -28, 20, 0, 2, 'm'); for (const s of [1, -1]) { t.cyl(C.sd, 3.4, 18, -32, 52, s * 9); t.cyl(C.sd, 8, 14, 0, 40, s * 26, 'z'); t.prof(C.ol, [[-16, 0], [-18, 13], [-8, 21], [12, 19], [18, 8], [14, 0]], 19, 0, 34, s * 34, 2.6); t.box(C.od, 14, 18, 11, 2, 18, s * 35, 1.6); t.star(-2, 45, s * 43.8, 5, s); }
    t.box(C.ol, 28, 14, 14, 12, 8, 35, 2); t.cyl(C.sd, 6.4, 6, 29, 15, 35, 'x'); for (let i = 0; i < 6; i++) { const a = i * 1.047; t.cyl(C.sd, 1.6, 30, 45, 15 + Math.sin(a) * 4, 35 + Math.cos(a) * 4, 'x', 'm', 1.6, 8); } t.cyl(C.st, 6, 3, 56, 15, 35, 'x'); t.cyl(C.cv, 5, 12, 2, 4, 35, 'z');
    t.box(C.ol, 32, 17, 17, 13, 7, -35, 2); for (const y of [11.5, 19.5]) for (const z of [-39, -31]) { t.cyl(C.rb, 3.3, 3, 29, y, z, 'x'); t.cyl(C.rd, 2.2, 4.6, 29.6, y, z, 'x', 'm', 0.6); } t.cyl(C.sd, 0.6, 30, -20, 68, -14);
    return { legL: at(leg(1), 0, 68, 15), legR: at(leg(-1), 0, 68, -15), gun: at(t.group(), 0, 70) };
  },
  drone() {
    const b = K(); b.prof(C.ol, [[-17, 2], [-19, 7], [-10, 13], [10, 13], [20, 7], [16, 1]], 17, 0, 0, 0, 2.4); b.prof(C.od, [[-10, 13], [-6, 17], [6, 17], [10, 13]], 11, 0, 0, 0, 1.2); b.ball(C.sd, 5.4, 14, 0, 0); b.cyl('#ff5a3a', 2, 2, 18.6, 0, 0, 'x', 'l'); b.mg(-4, -6, 0, 16);
    for (const x of [1, -1]) for (const z of [1, -1]) { b.put(new T.BoxGeometry(27, 3, 4), C.od, x * 16, 9, z * 14, 0, -x * z * 0.72, 0); b.cyl(C.sd, 4, 9, x * 26, 11, z * 23); b.cyl(C.sd, 1, 14, x * 9, -6, z * 8, 'y', 'm', 1, 6); } for (const z of [8, -8]) b.cyl(C.sd, 1.2, 28, 0, -13, z, 'x', 'm', 1.2, 6);
    const r = () => { const k = K(); for (const a of [0, 1.571]) k.put(new T.BoxGeometry(33, 0.8, 3), '#2b2d2f', 0, 0, 0, 0.0, a, 0, 'm'); k.cyl(C.st, 2, 3, 0, 0, 0); return k.group(); };
    return { body: at(b.group(), 0, 14), r1: at(r(), 26, 30, 23), r2: at(r(), 26, 30, -23), r3: at(r(), -26, 30, 23), r4: at(r(), -26, 30, -23) };
  },
  heli() {
    const b = K(); b.prof(C.ol, [[-36, 16], [-40, 34], [-28, 46], [8, 46], [28, 38], [50, 26], [56, 18], [48, 10], [20, 6], [-20, 7]], 30, 0, 0, 0, 6); b.prof(C.gl, [[8, 45], [27, 38], [47, 27], [38, 24], [12, 27]], 24, 0, 1.2, 0, 4, 'm'); b.prof(C.od, [[-30, 44], [-26, 53], [0, 54], [8, 45]], 20, 0, 0, 0, 3); for (const s of [1, -1]) { b.cyl(C.sd, 5, 16, -24, 47, s * 12, 'x'); b.cyl(C.rb, 3.6, 17, -25, 47, s * 12, 'x'); }
    b.prof(C.ol, [[-32, 26], [-34, 40], [-106, 41], [-106, 34]], 9, 0, 0, 0, 2); b.prof(C.od, [[-94, 36], [-108, 64], [-118, 64], [-108, 34]], 4, 0, 0, 0, 1); b.box(C.od, 13, 2, 36, -92, 37, 0, 0.6); b.box(C.wt, 5, 8, 9.6, -78, 33.5, 0, 0.4, 'm');
    for (const s of [1, -1]) { b.prof(C.od, [[-14, 0], [8, 0], [4, 3], [-12, 3]], 26, 0, 22, s * 26, 0.8); b.cyl(C.ol2, 6.6, 28, 0, 19, s * 35, 'x', 'p'); b.cyl(C.rb, 5.2, 1.4, 14.4, 19, s * 35, 'x'); for (let i = 0; i < 5; i++) b.cyl(C.rd, 1.3, 2, 15, 19 + Math.sin(i * 1.257) * 3, s * 35 + Math.cos(i * 1.257) * 3, 'x'); b.cyl(C.sd, 1.5, 74, 2, -5, s * 17, 'x'); for (const x of [-18, 20]) b.put(new T.CylinderGeometry(1.2, 1.2, 15, 6), C.sd, x, 2, s * 14, s * -0.42, 0, 0, 'm'); b.star(-22, 26, s * 15.3, 6, s); }
    b.ball(C.sd, 5, 44, 7, 0); b.cyl(C.sd, 1.6, 22, 57, 5, 0, 'x'); b.cyl(C.sd, 3, 12, -8, 58, 0);
    const r = K(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, g = new T.BoxGeometry(74, 1, 6.4); g.translate(41, 0, 0); r.put(g, '#2b2d2b', 0, 0, 0, 0, a, 0, 'm'); const e = new T.BoxGeometry(5, 1.2, 6.6); e.translate(75, 0, 0); r.put(e, C.am, 0, 0, 0, 0, a, 0, 'm'); } r.cyl(C.sd, 5, 5, 0, 0, 0);
    const q = K(); for (let i = 0; i < 2; i++) q.put(new T.BoxGeometry(27, 3, 0.8), '#2b2d2b', 0, 0, 0, 0, 0, i * 1.571, 'm'); q.cyl(C.sd, 2, 4, 0, 0, 0, 'z');
    return { body: at(b.group(), 0, 7), rotor: at(r.group(), -8, 72), tail: at(q.group(), -112, 65, 5) };
  },
  crate() { const b = K(); b.box(C.br, 42, 4, 34, 0, 0, 0, 0.6, 'm'); b.box(C.ol2, 38, 24, 30, 0, 4, 0, 1.4); for (const x of [-12, 12]) b.box(C.tan, 4, 25.6, 31.6, x, 3.6, 0, 0.4, 'm'); for (const s of [1, -1]) b.star(0, 16, s * 15.3, 6.4, s); b.box(C.wt, 14, 0.6, 4.4, 0, 28.2, 0, 0.1, 'm'); b.box(C.wt, 4.4, 0.6, 14, 0, 28.2, 0, 0.1, 'm'); b.box(C.ol, 20, 14, 18, 27, 0, 17, 1.2, 'p', 0, 0.4); return { body: at(b.group(), 0, 0) }; },
  // ---- towers: a stone and sandbag emplacement (twbase) with a head that turns ----
  twbase() {
    const b = K(); b.cyl('#8d877a', 47, 5, 0, 2.5, 0, 'y', 'm', 46, 20); for (let r = 0; r < 3; r++) for (let i = 0; i < 14; i++) { const a = (i + (r % 2) / 2) / 14 * 6.2832, c = ['#a59e8e', '#989182', '#b0a999'][(i * 5 + r * 3) % 3]; b.box(c, 9, 9.2, 18.4, Math.cos(a) * 37, 5 + r * 9.4, Math.sin(a) * 37, 1.6, 'm', 0, -a); }
    b.cyl('#6f6a5e', 36, 30, 0, 19, 0, 'y', 'm', 36, 20); b.cyl('#8f8a7c', 34, 2, 0, 34, 0, 'y', 'm', 34, 20);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 12; i++) { const a = (i + r / 2) / 12 * 6.2832; b.box((i + r) % 3 ? '#c2a468' : '#ad8f56', 11, 7.6, 20.5, Math.cos(a) * 37, 33 + r * 7, Math.sin(a) * 37, 3, 'm', 0, -a); }
    b.box(C.od, 14, 11, 10, 25, 34, 19, 1.4, 'p', 0, 0.7); b.star(0, 21, 43.4, 6, 1); return { body: at(b.group(), 0, 0) };
  },
  mgun() {
    const t = K(); t.cyl(C.sd, 9, 5, 0, 2, 0); t.cyl(C.st, 4.5, 24, 0, 14, 0); t.box(C.od, 20, 12, 24, -2, 24, 0, 2); for (const s of [1, -1]) { t.box(C.sd, 26, 7, 6, 4, 27, s * 8, 0.8, 'm'); t.cyl(C.sd, 2.6, 36, 34, 31, s * 8, 'x'); t.cyl(C.st, 3.6, 14, 24, 31, s * 8, 'x'); t.cyl(C.sd, 3.8, 6, 53, 31, s * 8, 'x'); t.box(C.br, 13, 11, 7, -4, 23, s * 16, 0.8, 'm'); }
    t.prof(C.ol, [[0, -9], [-5, 24], [-2, 24], [4, -9]], 46, 14, 24, 0, 0.8); t.box(C.rb, 5, 9, 8, 13, 31, 0, 0.5, 'm'); t.star(13.6, 40, 23.4, 0.1, 1); return { gun: at(t.group(), 0, 36) };
  },
  gat() {
    const t = K(); t.cyl(C.sd, 10, 5, 0, 2, 0); t.cyl(C.st, 5.5, 22, 0, 13, 0); t.box(C.od, 26, 17, 26, -4, 22, 0, 3); for (let i = 0; i < 6; i++) { const a = i * 1.047; t.cyl(C.sd, 2, 48, 38, 31 + Math.sin(a) * 5.4, Math.cos(a) * 5.4, 'x', 'm', 2, 8); } for (const x of [20, 40, 60]) t.cyl(x > 50 ? C.am : C.st, 8, 3.4, x, 31, 0, 'x'); t.cyl(C.st, 8.6, 12, 12, 31, 0, 'x');
    t.prof(C.ol, [[0, -10], [-6, 28], [-3, 28], [4, -10]], 50, 14, 24, 0, 0.8); t.cyl(C.od, 11, 14, -10, 26, 21, 'z', 'p'); t.cyl(C.od, 11, 14, -10, 26, -21, 'z', 'p'); t.cyl(C.cv, 4, 15, -10, 26, 21, 'z'); t.cyl(C.cv, 4, 15, -10, 26, -21, 'z'); return { gun: at(t.group(), 0, 36) };
  },
  cannon() {
    const t = K(); t.cyl(C.sd, 13, 5, 0, 2, 0); for (const s of [1, -1]) t.prof(C.ol, [[-15, 0], [-9, 24], [6, 27], [14, 0]], 6, 0, 4, s * 13, 1); t.box(C.sd, 30, 15, 16, -8, 19, 0, 2, 'm'); t.cyl(C.ol, 6.6, 50, 32, 27, 0, 'x', 'p', 5.2); t.cyl(C.od, 8.4, 12, 14, 27, 0, 'x', 'p'); t.cyl(C.sd, 8.8, 14, 62, 27, 0, 'x'); t.cyl(C.rb, 4.6, 14.6, 62.4, 27, 0, 'x');
    t.prof(C.ol2, [[0, -8], [-7, 27], [-3, 28], [5, -8]], 52, 15, 22, 0, 1); for (const z of [-20, -14, -8]) t.cyl(C.tan, 3, 15, -24, 7, z, 'y', 'm', 1.6); return { gun: at(t.group(), 0, 36) };
  },
  rocket() {
    const t = K(); t.cyl(C.sd, 13, 5, 0, 2, 0); t.box(C.od, 22, 20, 18, 0, 4, 0, 2.4); const e = 0.3, R = (x, y) => [Math.cos(e) * x - Math.sin(e) * y, 31 + Math.sin(e) * x + Math.cos(e) * y]; t.cyl(C.sd, 6, 40, 0, 30, 0, 'z');
    for (const s of [1, -1]) { let p = R(0, -13); t.box(C.ol, 50, 27, 25, p[0], p[1], s * 25, 2.4, 'p', e); p = R(-25, -10); t.box(C.sd, 5, 21, 20, p[0], p[1], s * 25, 1, 'm', e); for (const y of [-6.4, 6.4]) for (const z of [-6, 6]) { p = R(25, y); t.cyl(C.rb, 5.4, 2.4, p[0], p[1], s * 25 + z, 'x', 'm', 5.4, 12, e); p = R(29, y); t.cyl(C.rd, 3.9, 9, p[0], p[1], s * 25 + z, 'x', 'm', 0.6, 12, e); } p = R(4, 0); t.star(p[0], p[1], s * 38, 7, s); }
    return { gun: at(t.group(), 0, 36) };
  },
  beam() {
    const t = K(); t.cyl(C.sd, 13, 5, 0, 2, 0); for (const s of [1, -1]) t.prof(C.ol, [[-9, 0], [-7, 34], [7, 34], [9, 0]], 6, 0, 4, s * 19, 1); t.cyl(C.ol, 14, 34, -4, 33, 0, 'x', 'p'); t.cyl(C.od, 15.6, 5, -20, 33, 0, 'x', 'p'); for (const x of [16, 23, 30]) t.cyl('#b5743a', 12.6 - (x - 16) * 0.18, 4, x, 33, 0, 'x'); t.cyl(C.sd, 9.5, 24, 24, 33, 0, 'x'); t.cyl(C.st, 13, 7, 40, 33, 0, 'x', 'm', 15); t.cyl('#9ff4ff', 11, 7.6, 40.6, 33, 0, 'x', 'l'); t.box(C.sd, 24, 5, 12, -4, 46, 0, 1, 'm'); for (let i = 0; i < 4; i++) t.box(C.st, 2.4, 8, 14, -13 + i * 6, 47, 0, 0.4, 'm'); t.box(C.cv, 14, 18, 16, -22, 4, 0, 2, 'm'); t.cyl('#b5743a', 2.4, 40, 0, 33, 0, 'z'); return { gun: at(t.group(), 0, 36) };
  },
  coil() {
    const t = K(); t.box(C.od, 44, 14, 40, 0, 0, 0, 3); t.box(C.sd, 16, 9, 42, 0, 3, 0, 1, 'm'); t.cyl('#ffb648', 2, 1.6, 10, 9, 20.4, 'z', 'l'); t.cyl('#ff5a3a', 2, 1.6, 17, 9, 20.4, 'z', 'l'); t.cyl('#d8d2c0', 11, 10, 0, 18, 0); t.cyl(C.sd, 7, 60, 0, 48, 0, 'y', 'm', 4.4);
    for (let i = 0; i < 6; i++) { const g = new T.TorusGeometry(15 - i * 1.5, 2.8, 8, 20); g.rotateX(Math.PI / 2); t.put(g, '#c07a3c', 0, 26 + i * 8.4, 0, 0, 0, 0, 'm'); } const g = new T.TorusGeometry(15, 5, 10, 22); g.rotateX(Math.PI / 2); t.put(g, C.st, 0, 80, 0, 0, 0, 0, 'm'); t.ball('#bff4ff', 7.4, 0, 84, 0, 'l'); for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) t.put(new T.CylinderGeometry(1, 1, 46, 6), C.ol, x * 13, 34, z * 13, z * -0.36, 0, x * 0.36, 'm'); return { gun: at(t.group(), 0, 35) };
  },
  slight() { const b = K(); b.box(C.od, 40, 8, 40, 0, 0, 0, 2); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.2832; b.box(i % 3 ? '#c2a468' : '#ad8f56', 10, 8, 17, Math.cos(a) * 25, 0, Math.sin(a) * 25, 3, 'm', 0, -a); } b.cyl(C.st, 4, 66, 0, 40, 0); for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) b.put(new T.CylinderGeometry(1.4, 1.4, 38, 6), C.sd, x * 9, 24, z * 9, z * -0.45, 0, x * 0.45, 'm'); const t = K(); for (const s of [1, -1]) t.box(C.sd, 5, 26, 3, 0, 0, s * 16, 0.5, 'm'); t.cyl(C.ol, 15, 22, 0, 20, 0, 'x', 'p', 16.5); t.cyl(C.od, 10, 7, -13, 20, 0, 'x', 'p'); t.cyl(C.sd, 17.4, 4, 11, 20, 0, 'x'); t.cyl('#fff3c4', 14.6, 4.6, 11.6, 20, 0, 'x', 'l'); return { body: at(b.group(), 0, 0), gun: at(t.group(), 0, 70) }; },
  // ---- camp pieces (front faces +x) ----
  kennel() {
    const b = K(), W = '#8a6238', D = '#6e4b2a'; b.box(C.br, 62, 5, 74, 0, 0, 0, 1, 'm'); for (let i = 0; i < 5; i++) { for (const s of [1, -1]) b.box(i % 2 ? W : D, 52, 8, 4, 0, 5 + i * 8, s * 31, 0.8, 'm'); b.box(i % 2 ? W : D, 4, 8, 62, -25, 5 + i * 8, 0, 0.8, 'm'); for (const s of [1, -1]) b.box(i % 2 ? D : W, 4, 8, 17, 25, 5 + i * 8, s * 23, 0.8, 'm'); }
    b.box(W, 4, 12, 62, 25, 37, 0, 0.8, 'm'); b.box('#17110a', 40, 32, 28, 3, 5, 0, 0.5, 'm'); b.prof(W, [[-31, 0], [31, 0], [0, 25]], 52, 0, 45, 0, 0.6, 'm', 0, Math.PI / 2);
    for (const s of [1, -1]) b.put(new T.BoxGeometry(66, 4, 47), C.ol, 0, 60, s * 18.5, s * 0.66, 0, 0); b.box(C.od, 68, 4, 6, 0, 73, 0, 1); b.box(C.wt, 2, 11, 28, 28.4, 47, 0, 0.4, 'm'); b.box('#c8322a', 5, 3, 11, 38, 0, 22, 1, 'm'); b.cyl('#c9ccd0', 6.5, 4, 42, 2, -22, 'y', 'm', 7.5); b.cyl('#4f9fd0', 5.6, 0.8, 42, 4.1, -22); return { body: at(b.group(), 0, 0) };
  },
  bench() {
    const b = K(); for (const x of [-16, 16]) for (const z of [-44, 44]) b.box(C.br, 5, 27, 5, x, 0, z, 0.6, 'm'); for (let i = 0; i < 4; i++) b.box(i % 2 ? '#a5794a' : '#94693d', 10.5, 4, 104, -16 + i * 10.8, 27, 0, 0.6, 'm'); b.box('#7a5530', 34, 3, 92, 0, 9, 0, 0.6, 'm');
    b.box(C.ol, 22, 15, 26, -2, 12, 28); b.box(C.cv, 20, 11, 20, 2, 12, -4, 1.4, 'm'); b.box(C.ol2, 18, 12, 24, 2, 12, -32); b.star(9.3, 18, 0, 0.1, 1);
    // rifle, pistol, magazines and shells laid out on top
    b.box(C.sd, 5, 4, 46, -4, 31, -10, 0.8, 'm'); b.cyl(C.sd, 1.4, 26, -4, 33.4, -44, 'z'); b.box('#7a4a26', 6, 4, 16, -3, 31, 20, 1, 'm'); b.box(C.sd, 11, 3, 5, 3, 31, -2, 0.5, 'm'); b.box(C.sd, 3, 5, 12, -4, 35, -8, 0.6, 'm'); for (let i = 0; i < 3; i++) b.box('#4b5030', 9, 3, 4, 12, 31, -34 + i * 7, 0.4, 'm'); for (let i = 0; i < 4; i++) b.cyl('#d9a83c', 2, 9, 12, 35, 14 + i * 6, 'y', 'm', 1.2); b.box(C.od, 14, 9, 14, -8, 31, 40);
    return { body: at(b.group(), 0, 0) };
  },
  snest() {
    const b = K(), W = '#7a5532'; for (const x of [-1, 1]) for (const z of [-1, 1]) b.put(new T.BoxGeometry(6, 80, 6), W, x * 28, 39, z * 28, z * -0.09, 0, x * 0.09, 'm'); for (const s of [1, -1]) { for (const q of [1, -1]) { b.put(new T.BoxGeometry(3.6, 74, 3.6), C.br, s * 30, 38, 0, q * 0.72, 0, 0, 'm'); b.put(new T.BoxGeometry(3.6, 74, 3.6), C.br, 0, 38, s * 30, 0, 0, q * 0.72, 'm'); } }
    b.box('#94693d', 72, 5, 72, 0, 74, 0, 1, 'm'); for (let i = -3; i < 4; i++) b.box('#a5794a', 72, 1.4, 8.6, 0, 79, i * 10.2, 0.4, 'm'); for (let r = 0; r < 2; r++) { for (let i = 0; i < 4; i++) b.box((i + r) % 2 ? '#c2a468' : '#ad8f56', 11, 7.6, 18, -31, 80 + r * 7, -27 + i * 18, 3, 'm'); for (const s of [1, -1]) for (let i = 0; i < 3; i++) b.box((i + r) % 2 ? '#c2a468' : '#ad8f56', 18, 7.6, 11, -18 + i * 18, 80 + r * 7, s * 31, 3, 'm'); }
    for (let i = 0; i < 6; i++) b.box(C.br, 2.4, 2.4, 17, 37, 12 + i * 12, 0, 0.4, 'm'); for (const z of [-9, 9]) b.box(C.br, 3, 78, 3, 37, 0, z, 0.5, 'm');
    const f = K(); for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) f.box((i + r) % 2 ? '#c2a468' : '#ad8f56', 11, 7.6, 18, 31, 80 + r * 7, -27 + i * 18, 3, 'm'); return { body: at(b.group(), 0, 0), front: at(f.group(), 0, 0) };
  },
  wtower() {
    const b = K(), W = '#7a5532'; for (const x of [-1, 1]) for (const z of [-1, 1]) b.put(new T.BoxGeometry(7, 128, 7), W, x * 27, 62, z * 27, z * -0.06, 0, x * 0.06, 'm'); for (const y of [32, 84]) for (const s of [1, -1]) for (const q of [1, -1]) { b.put(new T.BoxGeometry(3.6, 70, 3.6), C.br, s * 28, y, 0, q * 0.8, 0, 0, 'm'); b.put(new T.BoxGeometry(3.6, 70, 3.6), C.br, 0, y, s * 28, 0, 0, q * 0.8, 'm'); }
    b.box('#94693d', 74, 6, 74, 0, 122, 0, 1, 'm'); for (const [x, z, r] of [[-34, 0, 0], [0, 34, 1.571], [0, -34, 1.571]]) for (const y of [134, 144]) b.box('#a5794a', 3.6, 5, 70, x, y, z, 0.5, 'm', 0, r); for (const z of [-33, 33]) b.box(W, 5, 62, 5, -33, 128, z, 0.6, 'm');
    const f = K(); for (const y of [134, 144]) f.box('#a5794a', 3.6, 5, 70, 34, y, 0, 0.5, 'm'); for (const z of [-33, 33]) f.box(W, 5, 62, 5, 33, 128, z, 0.6, 'm'); const g = new T.ConeGeometry(62, 26, 4); g.rotateY(Math.PI / 4); f.put(g, C.ol, 0, 201, 0); f.box(C.od, 90, 3, 90, 0, 186, 0, 1); f.cyl(C.sd, 6, 10, 42, 150, 22, 'x'); f.cyl('#fff3c4', 5, 10.6, 42.4, 150, 22, 'x', 'l'); return { body: at(b.group(), 0, 0), front: at(f.group(), 0, 0) };
  },
  mortar() {
    const b = K(); b.cyl('#7a6a48', 34, 2, 0, 1, 0, 'y', 'm', 34, 20); for (let r = 0; r < 2; r++) for (let i = 0; i < 13; i++) { const a = (i + r / 2) / 13 * 6.2832; if (r && i % 6 === 1) continue; b.box((i + r) % 3 ? '#c2a468' : '#ad8f56', 12, 8, 24, Math.cos(a) * 46, r * 7.4, Math.sin(a) * 46, 3, 'm', 0, -a); } b.cyl(C.sd, 14, 3, 0, 3, 0); b.box(C.ol, 16, 11, 24, -22, 1, -20, 1.6, 'p', 0, 0.5); for (let i = 0; i < 4; i++) b.cyl('#5f6a3a', 2.8, 13, 22 + (i % 2) * 7, 8, 18 + (i >> 1) * 7, 'y', 'm', 1.6);
    const t = K(), e = 1.05; t.cyl(C.ol, 6, 50, Math.cos(e) * 22, 4 + Math.sin(e) * 22, 0, 'x', 'p', 6, 14, e); t.cyl(C.sd, 7.4, 6, Math.cos(e) * 46, 4 + Math.sin(e) * 46, 0, 'x', 'm', 7.4, 14, e); t.cyl(C.rb, 5, 1, Math.cos(e) * 49.4, 4 + Math.sin(e) * 49.4, 0, 'x', 'm', 5, 12, e); for (const s of [1, -1]) t.put(new T.CylinderGeometry(1.8, 1.8, 36, 6), C.st, 22, 16, s * 9, s * -0.42, 0, 0.2, 'm'); t.box(C.sd, 9, 9, 13, -3, 1, 0, 1, 'm'); return { body: at(b.group(), 0, 0), gun: at(t.group(), 0, 2) };
  },
  pillbox() {
    const b = K(); b.cyl('#8f8b80', 56, 20, 0, 10, 0, 'y', 'm', 52, 8); b.cyl('#1a1a17', 48, 9, 0, 24, 0, 'y', 'm', 48, 8); b.cyl('#a39e91', 55, 11, 0, 33, 0, 'y', 'm', 55, 8); b.cyl('#8f8b80', 55, 7, 0, 42, 0, 'y', 'm', 36, 8); b.cyl(C.od, 13, 5, 0, 47, 0, 'y', 'p', 12); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.2832; b.box('#8f8b80', 7, 10, 7, Math.cos(a) * 47, 19, Math.sin(a) * 47, 0.8, 'm', 0, -a); } for (let i = 0; i < 9; i++) { const a = i / 9 * 6.2832 + 0.2; if (i % 4 !== 3) b.box(i % 2 ? '#c2a468' : '#ad8f56', 12, 9, 25, Math.cos(a) * 60, 0, Math.sin(a) * 60, 3, 'm', 0, -a); } b.star(55.6, 10, 0, 0.1, 1);
    const t = K(); t.cyl(C.sd, 4, 34, 58, 0, 0, 'x'); t.cyl(C.st, 6, 10, 48, 0, 0, 'x'); t.cyl(C.sd, 5.4, 7, 74, 0, 0, 'x'); return { body: at(b.group(), 0, 0), gun: at(t.group(), 0, 24) };
  },
  spost() {
    const b = K(); b.box('#8f8b80', 40, 7, 40, 0, 0, 0, 1.6, 'm'); b.box(C.ol, 20, 26, 26, -4, 7, 0, 1.8); b.box(C.sd, 2, 14, 16, 7, 13, 0, 0.4, 'm'); b.cyl(C.st, 3.2, 74, -4, 66, 0); b.box(C.br, 5, 5, 44, -4, 88, 0, 0.6, 'm'); for (const z of [-17, 17]) b.cyl(C.wt, 2.4, 8, -4, 96, z); b.box(C.cv, 14, 12, 16, 14, 7, 18, 1.6, 'm'); return { body: at(b.group(), 0, 0) };
  },
  dog() {
    const leg = (x, z) => { const k = K(); k.box('#7a4e28', 4.4, 13, 4, 0, -12, 0, 1, 'm'); k.box('#3a2614', 6, 2.6, 4.4, 1, -14, 0, 0.8, 'm'); return at(k.group(), x, 14, z); };
    const b = K(); b.prof('#8f5f33', [[-17, 13], [-19, 20], [-14, 25], [12, 27], [17, 23], [15, 13], [4, 11]], 13, 0, 0, 0, 3, 'm'); b.prof('#2e2116', [[-17, 22], [-14, 26.4], [12, 28], [14, 24]], 9, 0, 0, 0, 1.6, 'm'); b.box(C.ol, 13, 10, 15, 3, 17, 0, 1.6); b.star(3, 22, 7.8, 3, 1); b.prof('#8f5f33', [[12, 22], [15, 34], [24, 36], [27, 30], [20, 22]], 9, 0, 0, 0, 2, 'm'); b.box('#2e2116', 11, 5.6, 6, 30, 28, 0, 1.4, 'm'); b.box('#c8322a', 4, 4, 11, 14.6, 24, 0, 1, 'm', -0.4); for (const s of [1, -1]) { b.prof('#2e2116', [[-3, 0], [0, 9], [3, 0]], 2.4, 18, 35, s * 4, 0.4, 'm'); b.box('#f4e9c8', 1.6, 2, 1.4, 25.6, 32, s * 4.4, 0.2, 'm'); } b.put(new T.CylinderGeometry(1.4, 2.6, 18, 7), '#5d3d20', -24, 24, 0, 0, 0, 0.9, 'm');
    return { body: at(b.group(), 0, 0), fl: leg(12, 4.6), fr: leg(12, -4.6), bl: leg(-13, 4.6), br: leg(-13, -4.6) };
  },
  jet() {
    const b = K(); b.prof(C.st, [[-62, 0], [-64, 7], [-20, 12], [10, 11], [40, 8], [78, 1], [40, -4], [-20, -4]], 17, 0, 14, 0, 4); b.prof(C.gl, [[8, 10], [16, 17], [28, 17], [44, 8]], 9, 0, 14, 0, 2.6, 'm');
    for (const s of [1, -1]) { const w = new T.Shape(); w.moveTo(22, 6); w.lineTo(-22, 62); w.lineTo(-36, 62); w.lineTo(-30, 6); w.closePath(); const g = new T.ExtrudeGeometry(w, { depth: 2.4, bevelEnabled: false }); g.rotateX(s > 0 ? Math.PI / 2 : -Math.PI / 2); b.put(g, C.ol, 0, 17, 0); const q = new T.Shape(); q.moveTo(-42, 5); q.lineTo(-62, 30); q.lineTo(-72, 30); q.lineTo(-66, 5); q.closePath(); const h = new T.ExtrudeGeometry(q, { depth: 2, bevelEnabled: false }); h.rotateX(s > 0 ? Math.PI / 2 : -Math.PI / 2); b.put(h, C.od, 0, 18, 0); b.prof(C.od, [[-40, 0], [-64, 24], [-72, 24], [-64, 0]], 2.2, 0, 23, s * 7, 0.6); b.prof(C.sd, [[-46, 0], [18, 0], [24, 7], [-46, 8]], 9, 0, 9, s * 11, 1.6, 'm'); b.cyl(C.sd, 5, 9, -66, 16, s * 5, 'x'); b.cyl('#ff9a3a', 3.8, 9.6, -66.4, 16, s * 5, 'x', 'l'); b.cyl(C.wt, 1.6, 26, -14, 12, s * 36, 'x'); b.star(-18, 17.6, s * 30, 8, 'up'); }
    return { body: at(b.group(), 0, 0) };
  },
  radar() { const b = K(); b.box(C.od, 46, 8, 46, 0, 0, 0, 2); b.box(C.sd, 26, 14, 26, 0, 8, 0, 2, 'm'); b.cyl(C.sd, 6, 22, 0, 32, 0); b.box(C.cv, 12, 10, 12, -26, 8, 14, 1.5, 'm'); const g = new T.LatheGeometry([0, 8, 16, 24, 31].map(r => new T.Vector2(r + 0.01, r * r / 62)), 20), h = g.clone(); b.put(g, C.ol2, 6, 48, 0, 0, 0, -0.9, 'm'); const q = h.toNonIndexed(), p = q.attributes.position.array, n = q.attributes.normal.array; for (let i = 0; i < p.length; i += 9) for (let j = 0; j < 3; j++) { let t = p[i + j]; p[i + j] = p[i + 6 + j]; p[i + 6 + j] = t; } for (let i = 0; i < n.length; i++) n[i] = -n[i]; b.put(q, C.wt, 6, 48.6, 0, 0, 0, -0.9, 'm'); b.cyl(C.sd, 1, 26, 17, 56, 0, 'x', 'm', 1, 6, 0.67); b.ball(C.am, 3.4, 27, 64, 0, 'l'); return { body: at(b.group(), 0, 0) }; },
  chute() { const b = K(), n = 10; for (let i = 0; i < n; i++) { const g = new T.SphereGeometry(48, 3, 7, i / n * 6.2832, 6.2832 / n, 0, 1.25); g.scale(1, 0.72, 1); b.put(g, i % 2 ? C.wt : C.ol2, 0, 84, 0, 0, 0, 0, 'm'); const a = i / n * 6.2832, x = Math.cos(a) * 45, z = Math.sin(a) * 45, d = Math.hypot(x, z), L = Math.hypot(d, 64), q = new T.CylinderGeometry(0.5, 0.5, L, 4); q.rotateX(Math.PI / 2); const m = new T.Matrix4().lookAt(new T.Vector3(x, 95, z), new T.Vector3(0, 30, 0), new T.Vector3(0, 1, 0)); q.applyMatrix4(m); b.put(q, C.wt, x / 2, 63, z / 2, 0, 0, 0, 'm'); } return { body: at(b.group(), 0, 0) }; },
};
const cache = {};
window.VEH = { kinds: Object.keys(KINDS), make(k) { const M = cache[k] || (cache[k] = KINDS[k]()), root = new T.Group(), parts = {}; for (const n in M) { const p = M[n].clone(true); p.position.copy(M[n].position); p.userData.home = M[n].userData.home; parts[n] = p; root.add(p); } return { root, parts }; } };
})();
