"""Blender: tidy ComfyUI glbs for Last Gate Defender.
blender -b -P finish.py -- name [name ...]   (options via env: TURN=deg, HEAD=fraction)
- stands it on the ground, centred; characters/fronts face -Y in Blender (= +Z in glTF)
- towers: everything above HEAD*height becomes object 'head' with its pivot on the turret axis
- wall: long side along X
- textures shrunk + saved as JPEG; writes models/<name>.glb, preview renders, and FBX for Mixamo (characters)
"""
import bpy, bmesh, sys, os, math, json
from mathutils import Vector, Matrix

WORK = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.join(WORK, '..', 'zombie-defender', 'models')
CHARS = {'zombie_walker', 'zombie_runner', 'zombie_brute', 'zombie_wrecker', 'zombie_exploder', 'zombie_spitter', 'zombie_boss', 'zombie_king', 'soldier', 'hero', 'lt', 'elite'}
TEX = {'tree': 512, 'bush': 512, 'rock': 512, 'coin': 256, 'wall': 512}
CFG = json.load(open(os.path.join(WORK, 'cfg.json'))) if os.path.exists(os.path.join(WORK, 'cfg.json')) else {}

def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def bbox(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx

def one_mesh():
    ms = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in bpy.data.objects:
        o.select_set(o in ms)
    bpy.context.view_layer.objects.active = ms[0]
    if len(ms) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    # drop empties/parents, keep world transform
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for e in [x for x in bpy.data.objects if x.type != 'MESH']: bpy.data.objects.remove(e)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o

def normalize(o, name, height):
    c = CFG.get(name, {})
    turn = c.get('turn', 0)
    if turn:
        o.data.transform(Matrix.Rotation(math.radians(turn), 4, 'Z')); o.data.update()
    mn, mx = bbox([o])
    if name.startswith(('wall', 'gate')) and (mx.y - mn.y) > (mx.x - mn.x):
        o.data.transform(Matrix.Rotation(math.radians(90), 4, 'Z')); o.data.update(); mn, mx = bbox([o])
    print('  turn', turn, 'size', mx - mn)
    s = height / (mx.z - mn.z)
    o.location = (-(mn.x + mx.x) / 2 * s, -(mn.y + mx.y) / 2 * s, -mn.z * s)
    o.scale = (s, s, s)
    bpy.ops.object.transform_apply(location=True, scale=True)
    o.name = name

def split_head(o, frac):
    mn, mx = bbox([o]); zc = mn.z + (mx.z - mn.z) * frac
    bpy.ops.object.mode_set(mode='EDIT'); bm = bmesh.from_edit_mesh(o.data)
    for f in bm.faces: f.select = f.calc_center_median().z > zc
    bmesh.update_edit_mesh(o.data)
    bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    h = [x for x in bpy.data.objects if x.type == 'MESH' and x != o][0]
    h.name = 'head'; o.name = 'base'
    # pivot: centre of the base's top ring (the turret axis), at the cut height
    hm, hx = bbox([h]); bm_, bx = bbox([o])
    piv = Vector(((bm_.x + bx.x) / 2, (bm_.y + bx.y) / 2, zc))
    bpy.context.scene.cursor.location = piv
    for x in bpy.data.objects: x.select_set(x == h)
    bpy.context.view_layer.objects.active = h
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    root = bpy.data.objects.new('tower', None); bpy.context.scene.collection.objects.link(root)
    o.parent = root; h.parent = root

def shrink_tex(size):
    for im in bpy.data.images:
        if im.size[0] > size:
            im.scale(size, size)
        im.pack()

def export(name):
    os.makedirs(GAME, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(GAME, name + '.glb'), export_format='GLB', export_image_format='JPEG',
                              export_jpeg_quality=85, export_animations=False, export_yup=True, use_selection=False)

def for_mixamo(name):
    d = os.path.join(WORK, 'for_mixamo'); os.makedirs(d, exist_ok=True)
    bpy.ops.export_scene.fbx(filepath=os.path.join(d, name + '.fbx'), path_mode='COPY', embed_textures=True, object_types={'MESH'})

def preview(name):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = 512; sc.render.resolution_y = 512
    sc.render.film_transparent = False
    w = bpy.data.worlds.new('w'); sc.world = w
    ms = [o for o in bpy.data.objects if o.type == 'MESH']
    mn, mx = bbox(ms); size = max(mx - mn); cen = (mn + mx) / 2
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = size * 1.5
    d = os.path.join(WORK, 'preview'); os.makedirs(d, exist_ok=True)
    # front (from -Y), side (from +X), game view (tilted, from -Y above)
    for tag, direc in (('front', Vector((0, -1, 0))), ('side', Vector((1, 0, 0))), ('game', Vector((0, -0.55, 0.85)))):
        cam.location = cen + direc.normalized() * size * 4
        cam.rotation_euler = (cen - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(d, '%s_%s.png' % (name, tag))
        bpy.ops.render.render(write_still=True)

def run(name):
    clear()
    bpy.ops.import_scene.gltf(filepath=os.path.join(WORK, 'raw', name + '.glb'))
    o = one_mesh()
    tri = len(o.data.polygons)
    normalize(o, name, 1.8 if name in CHARS else 1.0)
    shrink_tex(TEX.get(name, 1024))
    if name.startswith('tower_'):
        split_head(o, CFG.get(name, {}).get('head', 0.45))
    if name in CHARS: for_mixamo(name)
    export(name)
    preview(name)
    print('DONE', name, tri, 'faces', os.path.getsize(os.path.join(GAME, name + '.glb')) // 1024, 'KB')

names = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for n in names:
    try: run(n)
    except Exception as e:
        import traceback; traceback.print_exc(); print('FAIL', n, e)
