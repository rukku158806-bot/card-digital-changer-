"""Write catalog.html (interactive preview) and catalog.png (contact sheet) from manifest.json.
Run from anywhere:  python3 tools/make_catalog.py"""
import json, os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
m = json.load(open(os.path.join(ROOT, 'manifest.json')))

# ---------- catalog.png ----------
cell, cols, pad = 160, 8, 26
cats = list(m['categories'].items())
rows = sum((len(v) + cols - 1) // cols for _, v in cats)
H = rows * (cell + pad) + len(cats) * 34 + 20
sheet = Image.new('RGB', (cols * cell, H), (24, 27, 33))
d = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype('DejaVuSans-Bold.ttf', 16); small = ImageFont.truetype('DejaVuSans.ttf', 12)
except Exception:
    font = small = ImageFont.load_default()
A = {a['id']: a for a in m['assets']}
y = 10
for cat, ids in cats:
    d.text((10, y + 6), cat.replace('_', ' ') + f'  ({len(ids)})', fill=(63, 208, 255), font=font)
    y += 34
    for i, k in enumerate(ids):
        x = (i % cols) * cell
        if i and i % cols == 0: y += cell + pad
        tile = Image.new('RGB', (cell - 8, cell - 8))
        td = ImageDraw.Draw(tile)
        for yy in range(0, cell, 12):
            for xx in range(0, cell, 12):
                td.rectangle([xx, yy, xx + 11, yy + 11], fill=(44, 48, 56) if (xx + yy) // 12 % 2 else (36, 40, 47))
        im = Image.open(os.path.join(ROOT, A[k]['file'])).resize((cell - 8, cell - 8), Image.LANCZOS)
        tile.paste(im, (0, 0), im)
        sheet.paste(tile, (x + 4, y))
        label = A[k]['name'] + (' ▶' if A[k]['animations'] else '')
        d.text((x + 6, y + cell - 6), label[:22], fill=(220, 226, 232), font=small)
    y += cell + pad
sheet.save(os.path.join(ROOT, 'catalog.png'), optimize=True)

# ---------- catalog.html ----------
data = [{'id': a['id'], 'name': a['name'], 'cat': a['category'], 'role': a['role'], 'file': a['file'], 'origin': a['origin'],
         'col': a['collision'], 'anims': {k: {'sheet': v['sheet'], 'n': v['frame_count'], 'fps': v['fps'], 'loop': v['loop']} for k, v in a['animations'].items()},
         'scene': a['godot_scene'], 'zone': a.get('zone')} for a in m['assets']]
html = '''<title>Defense Asset Catalogue</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
/* Layout: sticky filter bar over a responsive grid of sprite cards grouped by category */
:root { color-scheme: dark; --bg:#14171c; --panel:#1c2128; --line:#2b323c; --text:#e8edf2; --muted:#8e9aa7; --accent:#3fd0ff; --gold:#ffcc33; --ok:#4cd964;
  --chk1:#232830; --chk2:#2b313a; --display:"Space Grotesk", "Inter", system-ui, sans-serif; --body:"Inter", system-ui, sans-serif; --mono:"JetBrains Mono", ui-monospace, monospace; }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--text); font-family:var(--body); font-size:14px; padding-left:max(16px, env(safe-area-inset-left, 0px)); padding-right:max(16px, env(safe-area-inset-right, 0px)); padding-block:0 32px; }
header { padding-block:20px 8px; display:flex; flex-direction:column; gap:6px; }
h1 { font-family:var(--display); font-size:clamp(24px, 5vw, 34px); margin:0; letter-spacing:.3px; text-wrap:balance; }
h1 span { color:var(--accent); }
.sub { color:var(--muted); max-width:70ch; line-height:1.5; margin:0; }
.stats { display:flex; flex-wrap:wrap; gap:8px 18px; font-family:var(--mono); font-size:12px; color:var(--muted); }
.stats b { color:var(--text); }
.bar { position:sticky; top:env(safe-area-inset-top, 0px); z-index:5; background:rgba(20,23,28,.94); backdrop-filter:blur(6px); padding-block:10px; display:flex; flex-wrap:wrap; gap:8px; align-items:center; border-bottom:1px solid var(--line); }
body::before { content:""; position:fixed; inset:0 0 auto; height:env(safe-area-inset-top, 0px); z-index:10; background:var(--bg); }
.chip { border:1px solid var(--line); background:var(--panel); color:var(--muted); border-radius:999px; padding:6px 12px; font-size:13px; cursor:pointer; font-family:var(--body); }
.chip.on { background:var(--accent); color:#071018; border-color:var(--accent); font-weight:700; }
.chip:focus-visible, .ab:focus-visible { outline:2px solid var(--gold); outline-offset:2px; }
.tog { margin-left:auto; display:flex; gap:12px; color:var(--muted); font-size:13px; }
.tog label { display:flex; gap:6px; align-items:center; cursor:pointer; }
section h2 { font-family:var(--display); font-size:18px; margin:26px 0 10px; display:flex; gap:10px; align-items:baseline; }
section h2 small { color:var(--muted); font-family:var(--mono); font-size:12px; font-weight:400; }
.grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(168px, 1fr)); gap:12px; }
.card { background:var(--panel); border:1px solid var(--line); border-radius:12px; overflow:hidden; display:flex; flex-direction:column; min-width:0; }
.stage { position:relative; aspect-ratio:1; max-width:100%; background:repeating-conic-gradient(var(--chk1) 0 25%, var(--chk2) 0 50%) 0 0/16px 16px; }
.stage .spr { position:absolute; inset:0; background-repeat:no-repeat; background-size:100% 100%; image-rendering:auto; }
.stage svg { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; }
.meta { padding:8px 10px 10px; display:flex; flex-direction:column; gap:6px; min-width:0; }
.nm { font-weight:700; font-size:13.5px; }
.id { font-family:var(--mono); font-size:11px; color:var(--muted); overflow-wrap:anywhere; }
.abs { display:flex; flex-wrap:wrap; gap:4px; }
.ab { border:1px solid var(--line); background:#232a33; color:var(--text); border-radius:6px; padding:3px 7px; font-size:11.5px; font-family:var(--mono); cursor:pointer; }
.ab.on { border-color:var(--gold); color:var(--gold); }
.tag { font-family:var(--mono); font-size:10.5px; color:var(--ok); }
@media (prefers-reduced-motion: reduce) { .ab { opacity:.8; } }
</style>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=JetBrains+Mono&family=Space+Grotesk:wght@700&display=swap">
<header>
  <h1>Defense <span>Asset</span> Catalogue</h1>
  <p class="sub">Every object from the reference sheet, cut to its own transparent 256&times;256 PNG. Tap an animation to play it. Green outlines are the collision shapes, and the red dot is the origin the Godot scenes use.</p>
  <div class="stats" id="stats"></div>
</header>
<div class="bar" id="bar"><div class="tog"><label><input type="checkbox" id="colT" checked> Collision</label><label><input type="checkbox" id="orgT" checked> Origin</label></div></div>
<main id="main"></main>
<script>
const DATA = ''' + json.dumps(data) + ''';
const SRC = p => (window.ASSET_DATA && window.ASSET_DATA[p]) || p;
const cats = [...new Set(DATA.map(a => a.cat))];
const nAnim = DATA.reduce((s, a) => s + Object.keys(a.anims).length, 0), nFrames = DATA.reduce((s, a) => s + Object.values(a.anims).reduce((t, v) => t + v.n, 0), 0);
document.getElementById('stats').innerHTML = '<span><b>' + DATA.length + '</b> assets</span><span><b>' + cats.length + '</b> folders</span><span><b>' + nAnim + '</b> animations</span><span><b>' + nFrames + '</b> frames</span><span>256&times;256 px each</span>';
let filter = 'all';
const bar = document.getElementById('bar');
['all', ...cats].forEach(c => { const b = document.createElement('button'); b.className = 'chip' + (c === 'all' ? ' on' : ''); b.textContent = c === 'all' ? 'All' : c.replace(/_/g, ' '); b.onclick = () => { filter = c; bar.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b)); render(); }; bar.insertBefore(b, bar.lastElementChild); });
const players = new Map();
function svgFor(a) {
  const c = a.col; let s = '<svg viewBox="0 0 256 256">';
  const circ = ['effect', 'ability', 'pickup'].includes(a.role);
  s += '<g class="colg">' + (circ ? '<circle cx="' + c.circle.center[0] + '" cy="' + c.circle.center[1] + '" r="' + c.circle.radius + '" fill="rgba(76,217,100,.12)" stroke="#4cd964" stroke-width="2.5"/>'
    : (c.polygon.length > 2 ? '<polygon points="' + c.polygon.map(p => p.join(',')).join(' ') + '" fill="rgba(76,217,100,.12)" stroke="#4cd964" stroke-width="2.5"/>' : '')) + '</g>';
  s += '<g class="orgg"><circle cx="' + a.origin[0] + '" cy="' + a.origin[1] + '" r="5" fill="#ff4d4d" stroke="#fff" stroke-width="1.5"/></g></svg>';
  return s;
}
function play(card, a, an) {
  const spr = card.querySelector('.spr');
  clearInterval(players.get(card)); card.querySelectorAll('.ab').forEach(b => b.classList.toggle('on', b.dataset.an === an));
  if (an === 'still') { spr.style.backgroundImage = 'url(' + SRC(a.file) + ')'; spr.style.backgroundSize = '100% 100%'; spr.style.backgroundPosition = '0 0'; return; }
  const v = a.anims[an]; let i = 0;
  spr.style.backgroundImage = 'url(' + SRC(v.sheet) + ')'; spr.style.backgroundSize = (v.n * 100) + '% 100%';
  const step = () => { spr.style.backgroundPosition = (v.n > 1 ? (i / (v.n - 1)) * 100 : 0) + '% 0'; i++; if (i >= v.n) { if (v.loop) i = 0; else { clearInterval(players.get(card)); setTimeout(() => play(card, a, an), 600); } } };
  step(); players.set(card, setInterval(step, 1000 / v.fps));
}
function render() {
  players.forEach(t => clearInterval(t)); players.clear();
  const main = document.getElementById('main'); main.innerHTML = '';
  for (const cat of cats) {
    if (filter !== 'all' && filter !== cat) continue;
    const list = DATA.filter(a => a.cat === cat);
    const sec = document.createElement('section');
    sec.innerHTML = '<h2>' + cat.replace(/_/g, ' ') + ' <small>' + cat + '/ · ' + list.length + '</small></h2><div class="grid"></div>';
    const grid = sec.querySelector('.grid');
    for (const a of list) {
      const card = document.createElement('article'); card.className = 'card';
      const names = Object.keys(a.anims);
      card.innerHTML = '<div class="stage"><div class="spr" style="background-image:url(' + SRC(a.file) + ')"></div>' + svgFor(a) + '</div>' +
        '<div class="meta"><span class="nm">' + a.name + '</span><span class="id">' + a.file + '</span>' + (a.zone ? '<span class="tag">zone: ' + a.zone + '</span>' : '') +
        '<div class="abs"><button class="ab on" data-an="still">still</button>' + names.map(n => '<button class="ab" data-an="' + n + '">' + n + ' ·' + a.anims[n].n + '</button>').join('') + '</div></div>';
      card.querySelectorAll('.ab').forEach(b => b.onclick = () => play(card, a, b.dataset.an));
      grid.appendChild(card);
      if (names.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) play(card, a, names.find(n => a.anims[n].loop) || names[0]);
    }
    main.appendChild(sec);
  }
  applyToggles();
}
function applyToggles() {
  const c = document.getElementById('colT').checked, o = document.getElementById('orgT').checked;
  document.querySelectorAll('.colg').forEach(g => g.style.display = c ? '' : 'none');
  document.querySelectorAll('.orgg').forEach(g => g.style.display = o ? '' : 'none');
}
document.getElementById('colT').onchange = applyToggles; document.getElementById('orgT').onchange = applyToggles;
render();
</script>
'''
open(os.path.join(ROOT, 'catalog_body.html'), 'w').write(html)
full = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' + html.replace('<header>', '</head><body>\n<header>', 1) + '</body></html>\n'
open(os.path.join(ROOT, 'catalog.html'), 'w').write(full)
print('catalog.html and catalog.png written')
