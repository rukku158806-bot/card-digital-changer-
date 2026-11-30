"""Build the game-ready asset pack from the cut PNGs.

Run from the asset_pack folder:  python3 tools/build_pack.py
(After tools/cut_assets.py has cut every object out of the source sheet.)

Produces, for every asset:
  - collision data (footprint/hull polygon, circle, rectangle) and an origin
  - animation frames + horizontal sprite sheets where the asset animates
  - Godot 4 files: <id>.tscn (drag-and-drop scene), <id>_frames.tres (SpriteFrames),
    <id>_shape.tres (collision shape)
and for the whole pack: manifest.json, catalog.html, catalog.png
"""
import json, math, os
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter
from scipy import ndimage as nd
from scipy.spatial import ConvexHull

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = 'res://asset_pack/'
SIZE = 256
meta = json.load(open(os.path.join(ROOT, '_cut_meta.json')))

# ---------------------------------------------------------------- roles
ROLE = {}
for k, m in meta.items():
    f = m['folder']
    ROLE[k] = {'Defense_Towers': 'tower', 'Base_Structures': 'structure', 'Military_Units': 'unit', 'Air_Support': 'aircraft',
               'Special_Attacks': 'ability', 'Combat_Effects': 'effect', 'Utility': 'pickup', 'Terrain': 'terrain'}[f]
ROLE['ut_radar'] = 'structure'; ROLE['ut_energy_core'] = 'structure'
ROLE['ut_wall_repair'] = 'icon'; ROLE['ut_upgrade'] = 'icon'
ROLE['unit_drone'] = 'drone'
TERRAIN_SOLID = {'tr_trees', 'tr_tree', 'tr_rocks', 'tr_rubble', 'tr_mountain'}          # block movement
TERRAIN_ZONE = {'tr_water': 'slow', 'tr_pond': 'slow', 'tr_crater': 'slow', 'tr_snow_tile': 'slow',
                'tr_road': 'fast', 'tr_helipad': 'landing', 'tr_metal_pad': 'build_pad'}

# muzzle / emitter points on the 256x256 canvas (x, y) and flash colour
MUZZLE = {
    'tower_gun': ((70, 100), (110, 220, 255)), 'tower_missile': ((180, 52), (255, 150, 60)),
    'tower_laser': ((190, 46), (120, 230, 255)), 'tower_tesla': ((146, 50), (150, 200, 255)),
    'tower_cannon': ((163, 72), (255, 150, 50)), 'tower_mortar': ((122, 84), (255, 170, 80)),
    'tower_sniper': ((190, 72), (255, 230, 150)), 'tower_gatling': ((78, 138), (255, 210, 110)),
    'struct_bunker': ((128, 120), (255, 220, 120)),
    'unit_tank': ((46, 168), (255, 160, 60)), 'unit_apc': ((128, 108), (255, 220, 120)),
    'unit_mech': ((66, 122), (120, 220, 255)), 'unit_artillery': ((199, 92), (255, 160, 60)),
    'unit_rocket_launcher': ((150, 112), (255, 140, 60)),
}
ROTOR = {'air_helicopter': (122, 80, 70), 'air_gunship': (118, 66, 72)}

def load(k):
    m = meta[k]
    return Image.open(os.path.join(ROOT, m['folder'], k + '.png')).convert('RGBA')

# ---------------------------------------------------------------- collision
def simplify(poly, n):
    pts = [tuple(p) for p in poly]
    while len(pts) > n:
        best, bi = None, 0
        for i in range(len(pts)):
            a, b, c = pts[i - 1], pts[i], pts[(i + 1) % len(pts)]
            area = abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
            if best is None or area < best: best, bi = area, i
        pts.pop(bi)
    return pts

def hull(mask, n=16):
    ys, xs = np.nonzero(mask)
    if len(xs) < 3: return []
    pts = np.c_[xs, ys].astype(float)
    try:
        h = ConvexHull(pts)
    except Exception:
        return []
    poly = pts[h.vertices]
    return [[round(x, 1), round(y, 1)] for x, y in simplify(poly, n)]

def collision(k, im):
    a = np.asarray(im)[..., 3] > 128
    a = nd.binary_opening(a, iterations=1)
    if not a.any(): a = np.asarray(im)[..., 3] > 30
    ys, xs = np.nonzero(a)
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
    role = ROLE[k]
    full = hull(a, 16)
    # ground objects collide on their footprint: the lowest ~40% of the silhouette
    if role in ('tower', 'structure', 'unit') or k in TERRAIN_SOLID:
        cut = y1 - int((y1 - y0) * (0.42 if role != 'unit' else 0.55))
        fm = a.copy(); fm[:cut] = False
        foot = hull(fm, 12) or full
    else:
        foot = full
    cx, cy = float(xs.mean()), float(ys.mean())
    r = float(np.sqrt(((xs - cx) ** 2 + (ys - cy) ** 2)).max() * (0.62 if role in ('effect', 'ability') else 0.8))
    return {'polygon': foot, 'hull': full, 'circle': {'center': [round(cx, 1), round(cy, 1)], 'radius': round(r, 1)},
            'rect': [x0, y0, x1 - x0 + 1, y1 - y0 + 1]}

# ---------------------------------------------------------------- frame helpers
def blank(): return Image.new('RGBA', (SIZE, SIZE))

def glow(color, radius, alpha=1.0):
    r = int(radius * 2.2) + 2
    g = Image.new('RGBA', (r * 2, r * 2))
    a = np.zeros((r * 2, r * 2), np.float32)
    yy, xx = np.mgrid[0:r * 2, 0:r * 2]
    d = np.sqrt((xx - r) ** 2 + (yy - r) ** 2) / radius
    a = np.clip(1 - d / 2.2, 0, 1) ** 2 * alpha
    core = np.clip(1 - d * 1.6, 0, 1)
    rgb = np.zeros((r * 2, r * 2, 3), np.float32)
    for i in range(3): rgb[..., i] = color[i] * (1 - core) + 255 * core
    return Image.fromarray(np.dstack([rgb, np.clip(a + core, 0, 1) * 255]).astype(np.uint8), 'RGBA')

def paste_center(base, overlay, x, y):
    base.alpha_composite(overlay, (int(x - overlay.width / 2), int(y - overlay.height / 2)))

def add_light(im, overlay, x, y):
    """Additive glow: brightens what is under it and adds its own alpha."""
    layer = blank(); paste_center(layer, overlay, x, y)
    base = np.asarray(im).astype(np.float32); L = np.asarray(layer).astype(np.float32)
    la = L[..., 3:4] / 255
    rgb = np.clip(base[..., :3] + L[..., :3] * la, 0, 255)
    a = np.clip(base[..., 3:4] + L[..., 3:4], 0, 255)
    return Image.fromarray(np.concatenate([rgb, a], -1).astype(np.uint8), 'RGBA')

def transform(im, scale=1.0, dx=0, dy=0, rot=0, alpha=1.0, anchor=(128, 128), sx=None, sy=None, bright=1.0):
    sx = scale if sx is None else sx; sy = scale if sy is None else sy
    out = im
    if bright != 1.0:
        rgb = ImageEnhance.Brightness(im.convert('RGB')).enhance(bright)
        out = Image.merge('RGBA', (*rgb.split(), im.split()[3]))
    w, h = max(1, int(SIZE * sx)), max(1, int(SIZE * sy))
    out = out.resize((w, h), Image.LANCZOS)
    if rot: out = out.rotate(rot, resample=Image.BICUBIC, expand=False)
    canvas = blank()
    ax, ay = anchor
    canvas.alpha_composite(out, (int(ax - ax * sx + dx), int(ay - ay * sy + dy)))
    if alpha < 1:
        a = canvas.split()[3].point(lambda v: int(v * alpha))
        canvas.putalpha(a)
    return canvas

def shift_alpha_only(im, dx, dy):
    c = blank(); c.alpha_composite(im, (dx, dy)); return c

# ---------------------------------------------------------------- animations
def anims_for(k, im):
    role, m = ROLE[k], meta[k]
    origin = tuple(m['origin'])
    A = {}
    if k in MUZZLE:
        (mx, my), col = MUZZLE[k]
        dirx, diry = mx - 128, my - 160
        n = math.hypot(dirx, diry) or 1; dirx, diry = dirx / n, diry / n
        frames = []
        for i, (rec, fl) in enumerate([(0, 0), (4, 1.0), (3, 0.7), (2, 0.35), (1, 0.1), (0, 0)]):
            f = shift_alpha_only(im, int(-dirx * rec), int(-diry * rec))
            if fl:
                if k == 'tower_tesla':
                    f = add_light(f, glow(col, 26 * fl), mx, my)
                    d = ImageDraw.Draw(f); rnd = np.random.RandomState(i)
                    for _ in range(4):
                        pts = [(mx, my)]
                        ang = rnd.uniform(0, 6.28)
                        for j in range(1, 6): pts.append((mx + math.cos(ang) * 14 * j + rnd.uniform(-6, 6), my + math.sin(ang) * 14 * j + rnd.uniform(-6, 6)))
                        d.line(pts, fill=(220, 240, 255, int(230 * fl)), width=2)
                elif k == 'tower_laser':
                    f = add_light(f, glow(col, 20 * fl), mx, my)
                    d = ImageDraw.Draw(f)
                    ex, ey = mx + (mx - 128) * 1.2, my + (my - 160) * 1.2
                    d.line([(mx, my), (ex, ey)], fill=(150, 235, 255, int(200 * fl)), width=int(8 * fl) + 2)
                    d.line([(mx, my), (ex, ey)], fill=(240, 255, 255, int(255 * fl)), width=int(3 * fl) + 1)
                elif k in ('tower_mortar', 'tower_missile', 'unit_rocket_launcher'):
                    f = add_light(f, glow(col, 18 * fl), mx, my)
                    smoke = glow((180, 180, 180), 14 + 10 * (1 - fl), 0.6 * fl)
                    paste_center(f, smoke, mx - dirx * 6, my - diry * 6 - 8 * (1 - fl))
                else:
                    f = add_light(f, glow(col, 16 * fl + 4), mx, my)
            frames.append(f)
        A['fire'] = {'frames': frames, 'fps': 18, 'loop': False}
    if role == 'tower' or k in ('struct_shield_generator', 'ut_energy_core', 'ut_radar'):
        frames = []
        for i in range(6):
            p = 0.5 + 0.5 * math.sin(i / 6 * 6.283)
            f = im.copy()
            if k in ('struct_shield_generator', 'ut_energy_core', 'tower_tesla', 'tower_laser'):
                f = add_light(f, glow((90, 180, 255), 22 + 8 * p, 0.35 + 0.35 * p), 128, 90 if k != 'ut_energy_core' else 150)
            else:
                f = transform(im, bright=1.0 + 0.06 * p)
            frames.append(f)
        A['idle'] = {'frames': frames, 'fps': 8, 'loop': True}
    if k == 'unit_mech':
        A['walk'] = {'frames': [transform(im, dy=-abs(math.sin(i / 8 * 6.283)) * 6, sy=1 - 0.03 * abs(math.cos(i / 8 * 6.283)), rot=math.sin(i / 8 * 6.283) * 3, anchor=origin) for i in range(8)], 'fps': 10, 'loop': True}
    elif role == 'unit':
        A['move'] = {'frames': [transform(im, dy=(i % 2) * -1.5, rot=math.sin(i / 6 * 6.283) * 0.8, anchor=origin) for i in range(6)], 'fps': 12, 'loop': True}
    if role == 'drone' or k in ('sp_drone_swarm', 'sp_repair_drone'):
        frames = []
        for i in range(8):
            t = i / 8 * 6.283
            f = transform(im, dy=math.sin(t) * 5, anchor=origin)
            if role == 'drone':
                for (x, y) in [(58, 92), (198, 92), (78, 160), (178, 160)]:
                    f = add_light(f, glow((90, 200, 255), 8 + 4 * math.sin(t * 2 + x)), x, y + math.sin(t) * 5)
            frames.append(f)
        A['hover'] = {'frames': frames, 'fps': 12, 'loop': True}
    if role == 'aircraft':
        frames = []
        for i in range(8):
            t = i / 8 * 6.283
            f = transform(im, dy=math.sin(t) * 4, rot=math.sin(t) * 1.5)
            if k in ROTOR:
                x, y, r = ROTOR[k]
                d = ImageDraw.Draw(f, 'RGBA')
                for blade in range(2):
                    a = t * 2 + blade * math.pi / 2 + i * 0.7
                    d.line([(x - math.cos(a) * r, y + math.sin(t) * 4 - math.sin(a) * r * 0.35), (x + math.cos(a) * r, y + math.sin(t) * 4 + math.sin(a) * r * 0.35)], fill=(40, 45, 55, 150), width=4)
                d.ellipse([x - r, y - r * 0.35 + math.sin(t) * 4, x + r, y + r * 0.35 + math.sin(t) * 4], outline=(200, 210, 220, 60), width=2)
            else:
                ex, ey = (206, 118) if k != 'air_bomber' else (200, 140)
                f = add_light(f, glow((90, 190, 255), 10 + 5 * (0.5 + 0.5 * math.sin(t * 2)), 0.8), ex, ey + math.sin(t) * 4)
            frames.append(f)
        A['fly'] = {'frames': frames, 'fps': 12, 'loop': True}
    if role == 'ability' and k not in ('sp_drone_swarm', 'sp_repair_drone'):
        frames = []
        n = 12
        for i in range(n):
            t = i / (n - 1)
            if k == 'sp_supply_drop':
                f = transform(im, dy=-120 * (1 - t) ** 2, scale=1 + 0.25 * (1 - t), anchor=origin, alpha=min(1, 0.3 + t * 2))
            elif k == 'sp_nuke':
                grow = min(1, 0.15 + t * 1.3)
                f = transform(im, sx=0.6 + 0.4 * grow, sy=grow, anchor=origin, alpha=1 if t < 0.8 else (1 - t) * 5, bright=1.4 - 0.4 * t)
            else:
                grow = min(1, 0.25 + t * 1.6)
                f = transform(im, scale=grow, anchor=origin, alpha=1 if t < 0.75 else (1 - t) * 4, bright=1.3 - 0.3 * t)
            frames.append(f)
        A['play'] = {'frames': frames, 'fps': 14, 'loop': False}
    if k == 'fx_explosion':
        A['explode'] = {'frames': [transform(im, scale=0.2 + 1.0 * (1 - (1 - i / 11) ** 2), rot=i * 2, anchor=(128, 160), alpha=1 if i < 7 else (11 - i) / 5, bright=1.6 - 0.07 * i) for i in range(12)], 'fps': 20, 'loop': False}
    if k == 'fx_fire':
        A['burn'] = {'frames': [transform(im, sx=1 + 0.06 * math.sin(i * 1.7), sy=1 + 0.12 * math.sin(i / 8 * 6.283), anchor=origin, bright=1 + 0.15 * math.sin(i * 2.3)) for i in range(8)], 'fps': 14, 'loop': True}
    if k == 'fx_smoke':
        A['rise'] = {'frames': [transform(im, scale=0.5 + 0.6 * i / 11, dy=-30 * i / 11, anchor=origin, alpha=min(1, (i + 1) / 3) * (1 if i < 7 else (11 - i) / 5)) for i in range(12)], 'fps': 12, 'loop': False}
    if k == 'fx_energy_blast':
        A['beam'] = {'frames': [transform(im, sx=1 + 0.25 * math.sin(i / 8 * 6.283), anchor=(128, 246), bright=1 + 0.25 * math.sin(i / 8 * 6.283 + 1)) for i in range(8)], 'fps': 16, 'loop': True}
    if k == 'fx_missile_trail':
        frames = []
        for i in range(8):
            f = transform(im, bright=1 + 0.1 * math.sin(i * 2.1))
            arr = np.asarray(f).copy()
            reveal = int(SIZE * (0.15 + 0.85 * min(1, (i + 1) / 6)))
            arr[reveal:, :, 3] = (arr[reveal:, :, 3] * 0.0).astype(np.uint8)
            frames.append(Image.fromarray(arr, 'RGBA'))
        A['launch'] = {'frames': frames, 'fps': 14, 'loop': False}
    if role == 'pickup':
        frames = []
        for i in range(8):
            t = i / 8 * 6.283
            f = transform(im, dy=-6 * (0.5 + 0.5 * math.sin(t)), anchor=origin)
            if i in (2, 3):
                arr = np.asarray(f).astype(np.float32)
                yy, xx = np.mgrid[0:SIZE, 0:SIZE]
                band = np.exp(-((xx + yy - (180 + 80 * (i - 2)) * 1.4) / 18) ** 2) * 0.6
                arr[..., :3] = np.clip(arr[..., :3] + 255 * band[..., None] * (arr[..., 3:4] / 255), 0, 255)
                f = Image.fromarray(arr.astype(np.uint8), 'RGBA')
            frames.append(f)
        A['idle'] = {'frames': frames, 'fps': 10, 'loop': True}
    if k == 'ut_upgrade':
        A['pulse'] = {'frames': [transform(im, scale=1 + 0.06 * math.sin(i / 8 * 6.283), bright=1 + 0.2 * math.sin(i / 8 * 6.283)) for i in range(8)], 'fps': 10, 'loop': True}
    if k in ('tr_water', 'tr_pond'):
        frames = []
        base = np.asarray(im).astype(np.float32)
        blue = (base[..., 2] > base[..., 0] + 30) & (base[..., 3] > 100)
        yy, xx = np.mgrid[0:SIZE, 0:SIZE]
        for i in range(8):
            wave = np.sin((xx * 0.12 + yy * 0.18) + i / 8 * 6.283) * 18
            arr = base.copy()
            arr[..., :3] = np.where(blue[..., None], np.clip(arr[..., :3] + wave[..., None], 0, 255), arr[..., :3])
            frames.append(Image.fromarray(arr.astype(np.uint8), 'RGBA'))
        A['ripple'] = {'frames': frames, 'fps': 8, 'loop': True}
    return A

# ---------------------------------------------------------------- Godot writers
def gd_vec_array(pts, origin):
    ox, oy = origin
    return 'PackedVector2Array(' + ', '.join(f'{x - ox:.1f}, {y - oy:.1f}' for x, y in pts) + ')'

def write_spriteframes(path, folder, k, anims):
    ext, subs, animlist = [], [], []
    for ai, (an, a) in enumerate(anims.items()):
        ext.append(f'[ext_resource type="Texture2D" path="{RES}{folder}/{k}_{an}_sheet.png" id="{ai + 1}_{an}"]')
        frames = []
        for fi in range(len(a['frames'])):
            sid = f'AtlasTexture_{an}_{fi}'
            subs.append(f'[sub_resource type="AtlasTexture" id="{sid}"]\natlas = ExtResource("{ai + 1}_{an}")\nregion = Rect2({fi * SIZE}, 0, {SIZE}, {SIZE})')
            frames.append('{\n"duration": 1.0,\n"texture": SubResource("' + sid + '")\n}')
        animlist.append('{\n"frames": [' + ', '.join(frames) + '],\n"loop": ' + ('true' if a['loop'] else 'false') + ',\n"name": &"' + an + '",\n"speed": ' + f"{float(a['fps']):.1f}" + '\n}')
    # always include a still "default" animation from the static PNG
    ext.append(f'[ext_resource type="Texture2D" path="{RES}{folder}/{k}.png" id="0_still"]')
    animlist.insert(0, '{\n"frames": [{\n"duration": 1.0,\n"texture": ExtResource("0_still")\n}],\n"loop": true,\n"name": &"default",\n"speed": 5.0\n}')
    with open(path, 'w') as f:
        f.write(f'[gd_resource type="SpriteFrames" load_steps={len(ext) + len(subs) + 1} format=3]\n\n')
        f.write('\n'.join(ext) + '\n\n' + '\n\n'.join(subs) + '\n\n[resource]\nanimations = [' + ', '.join(animlist) + ']\n')

BODY = {'tower': 'StaticBody2D', 'structure': 'StaticBody2D', 'unit': 'CharacterBody2D', 'drone': 'CharacterBody2D',
        'aircraft': 'Area2D', 'ability': 'Area2D', 'effect': 'Area2D', 'pickup': 'Area2D', 'icon': 'Node2D'}

def node_name(k): return ''.join(p.capitalize() for p in k.split('_'))

def write_scene(path, folder, k, col, anims, origin):
    role = ROLE[k]
    if role == 'terrain': body = 'StaticBody2D' if k in TERRAIN_SOLID else 'Area2D'
    else: body = BODY[role]
    ext = [f'[ext_resource type="Texture2D" path="{RES}{folder}/{k}.png" id="1_tex"]']
    if anims: ext.append(f'[ext_resource type="SpriteFrames" path="{RES}{folder}/{k}_frames.tres" id="2_frames"]')
    subs, nodes = [], []
    use_circle = role in ('effect', 'ability', 'pickup')
    if use_circle:
        subs.append(f'[sub_resource type="CircleShape2D" id="CircleShape2D_1"]\nradius = {col["circle"]["radius"]:.1f}')
    nodes.append(f'[node name="{node_name(k)}" type="{body}"]')
    meta_lines = [f'metadata/asset_id = "{k}"', f'metadata/category = "{folder}"']
    if k in TERRAIN_ZONE: meta_lines.append(f'metadata/zone = "{TERRAIN_ZONE[k]}"')
    nodes[-1] += '\n' + '\n'.join(meta_lines)
    off = f'Vector2({-origin[0]}, {-origin[1]})'
    if anims:
        first = next(iter(anims))
        auto = 'true' if anims[first]['loop'] else 'false'
        nodes.append(f'[node name="Sprite" type="AnimatedSprite2D" parent="."]\nsprite_frames = ExtResource("2_frames")\nanimation = &"{first if anims[first]["loop"] else "default"}"\nautoplay = "{first if anims[first]["loop"] else "default"}"\ncentered = false\noffset = {off}')
    else:
        nodes.append(f'[node name="Sprite" type="Sprite2D" parent="."]\ntexture = ExtResource("1_tex")\ncentered = false\noffset = {off}')
    if body != 'Node2D':
        if use_circle:
            cx, cy = col['circle']['center']
            nodes.append(f'[node name="Collision" type="CollisionShape2D" parent="."]\nposition = Vector2({cx - origin[0]:.1f}, {cy - origin[1]:.1f})\nshape = SubResource("CircleShape2D_1")')
        elif col['polygon']:
            nodes.append(f'[node name="Collision" type="CollisionPolygon2D" parent="."]\npolygon = {gd_vec_array(col["polygon"], origin)}')
    with open(path, 'w') as f:
        f.write(f'[gd_scene load_steps={len(ext) + len(subs) + 1} format=3]\n\n' + '\n'.join(ext) + '\n\n' + ('\n\n'.join(subs) + '\n\n' if subs else '') + '\n\n'.join(nodes) + '\n')

def write_shape(path, col, origin, role):
    if role in ('effect', 'ability', 'pickup'):
        txt = f'[gd_resource type="CircleShape2D" format=3]\n\n[resource]\nradius = {col["circle"]["radius"]:.1f}\n'
    else:
        txt = f'[gd_resource type="ConvexPolygonShape2D" format=3]\n\n[resource]\npoints = {gd_vec_array(col["polygon"], origin)}\n'
    open(path, 'w').write(txt)

# ---------------------------------------------------------------- build
manifest = {'name': 'Sci-Fi Defense Asset Pack', 'version': 1, 'frame_size': [SIZE, SIZE],
            'godot_root': RES, 'coordinate_note': 'All points are in pixels on the 256x256 canvas; Godot files use them relative to the origin.',
            'categories': {}, 'assets': []}
for k, m in meta.items():
    folder = m['folder']
    im = load(k)
    col = collision(k, im)
    anims = anims_for(k, im)
    origin = m['origin']
    adir = os.path.join(ROOT, folder)
    entry = {'id': k, 'name': m['name'], 'category': folder, 'role': ROLE[k], 'file': f'{folder}/{k}.png', 'size': [SIZE, SIZE],
             'content_box': m['content_box'], 'origin': origin, 'origin_kind': m['origin_kind'],
             'collision': col, 'godot_scene': f'{folder}/{k}.tscn', 'godot_shape': f'{folder}/{k}_shape.tres', 'animations': {}}
    if k in TERRAIN_ZONE: entry['zone'] = TERRAIN_ZONE[k]
    if k in MUZZLE: entry['muzzle'] = list(MUZZLE[k][0])
    for an, a in anims.items():
        fdir = os.path.join(adir, f'{k}_frames')
        os.makedirs(fdir, exist_ok=True)
        sheet = Image.new('RGBA', (SIZE * len(a['frames']), SIZE))
        files = []
        for i, fr in enumerate(a['frames']):
            fn = f'{an}_{i:02d}.png'
            fr.save(os.path.join(fdir, fn), optimize=True)
            files.append(f'{folder}/{k}_frames/{fn}')
            sheet.paste(fr, (i * SIZE, 0))
        sheet.save(os.path.join(adir, f'{k}_{an}_sheet.png'), optimize=True)
        entry['animations'][an] = {'sheet': f'{folder}/{k}_{an}_sheet.png', 'frames': files, 'frame_count': len(files), 'fps': a['fps'], 'loop': a['loop']}
    if anims:
        write_spriteframes(os.path.join(adir, f'{k}_frames.tres'), folder, k, anims)
        entry['godot_spriteframes'] = f'{folder}/{k}_frames.tres'
    write_scene(os.path.join(adir, f'{k}.tscn'), folder, k, col, anims, origin)
    write_shape(os.path.join(adir, f'{k}_shape.tres'), col, origin, ROLE[k])
    manifest['assets'].append(entry)
    manifest['categories'].setdefault(folder, []).append(k)
    print(f'{k:28s} anims: {", ".join(f"{a}({len(v["frames"])})" for a, v in anims.items()) or "-"}')
json.dump(manifest, open(os.path.join(ROOT, 'manifest.json'), 'w'), indent=1)
print(len(manifest['assets']), 'assets,', sum(len(a['animations']) for a in manifest['assets']), 'animations')
