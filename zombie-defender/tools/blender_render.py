"""
Last Gate Defender - Blender sprite renderer
=============================================
Renders 3D models into the 2D sprite images the game uses, all from the same
camera and light so everything matches.

HOW TO USE (Blender 3.6 or 4.x)
1. Open a new .blend file and save it somewhere (the images go next to it, in game_art/).
2. Put each model in its own TOP-LEVEL collection, standing on the ground at the
   world origin (0, 0, 0), FACING THE -Y DIRECTION (towards the default front view).
   Name the collection after the sprite you want:

     ch_<name>     a character with a walk cycle, e.g. ch_walker, ch_runner, ch_brute,
                   ch_wrecker, ch_exploder, ch_spitter, ch_boss, ch_hero,
                   ch_soldier1 .. ch_soldier4
                   -> ch_<name>.png: 4 rows (facing SE, SW, NE, NW) x 4 walk frames.
                   The walk frames are taken evenly from the armature's action
                   (or from the scene's frame range if it has no action).

     kt_<name>     a turret, e.g. kt_mg (machine gun) or kt_cannon.
                   Objects whose name starts with "head" are the part that turns
                   (barrels and housing); everything else is the base.
                   -> kt_<name>_base.png (the base) and kt_<name>_rot.png
                      (the head at 16 angles in one strip).

     art_<name>    a single still, e.g. art_tr_tree, art_tr_rocks, art_tower_tesla
                   -> <name>.png (the art_ prefix is dropped).

   Collections whose names start with anything else are left alone
   (put your ground, extra lights, references etc. there).
3. Open the Scripting tab, open this file, press Run Script (or run headless:
   blender yourfile.blend --background --python blender_render.py).
4. Send the game_art folder back and it gets dropped into zombie-defender/art/.

Tweak the SETTINGS below to change the camera angle, light, size and quality.
"""
import bpy, os, math
import numpy as np
from mathutils import Matrix, Vector

# ---------------- SETTINGS ----------------
CAM_TILT = 50          # degrees the camera leans back from looking straight down (ad look: 45-55)
SUN_ANGLE = (25, 0, -35)   # sun rotation in degrees (x, y, z): warm light from the upper left
SUN_STRENGTH = 3.5
SUN_COLOR = (1.0, 0.95, 0.85)
AMBIENT = 0.45         # how bright the shadows are (sky light)
SAMPLES = 48           # render quality; raise for smoother, lower for faster
RES = 2                # 2 = twice the game's on-screen size (sharp on phones)
# how many metres fit in the picture: bigger number = the model looks smaller
CHAR_VIEW = 1.7        # characters (about 1.8 m tall people)
TURRET_VIEW = 3.2      # turrets
STILL_VIEW = 5.0       # trees, rocks, buildings
OUT_DIR = '//game_art/'
# ------------------------------------------

scene = bpy.context.scene
OUT = bpy.path.abspath(OUT_DIR)
TMP = os.path.join(OUT, '_tmp')
os.makedirs(TMP, exist_ok=True)


def setup_render():
    r = scene.render
    r.engine = 'CYCLES'
    r.film_transparent = True
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    r.resolution_percentage = 100
    scene.cycles.samples = SAMPLES
    try:
        scene.cycles.use_denoising = True
    except Exception:
        pass
    scene.view_settings.view_transform = 'Standard'   # bright, punchy colours like the ads
    scene.view_settings.look = 'None'
    world = scene.world or bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs[0].default_value = (0.75, 0.85, 1.0, 1)
        bg.inputs[1].default_value = AMBIENT


def make_rig():
    rig = bpy.data.collections.get('_render_rig') or bpy.data.collections.new('_render_rig')
    if rig.name not in scene.collection.children:
        scene.collection.children.link(rig)
    def obj(name, data):
        o = bpy.data.objects.get(name)
        if not o:
            o = bpy.data.objects.new(name, data)
            rig.objects.link(o)
        return o
    cam = obj('_sprite_cam', bpy.data.cameras.new('_sprite_cam'))
    cam.data.type = 'ORTHO'
    t = math.radians(CAM_TILT)
    cam.location = (0, -30 * math.sin(t), 30 * math.cos(t))
    cam.rotation_euler = (t, 0, 0)
    cam.data.clip_end = 200
    scene.camera = cam
    sun = obj('_sprite_sun', bpy.data.lights.new('_sprite_sun', 'SUN'))
    sun.data.energy = SUN_STRENGTH
    sun.data.color = SUN_COLOR
    sun.data.angle = math.radians(8)    # soft shadow edge
    sun.rotation_euler = tuple(math.radians(a) for a in SUN_ANGLE)
    ground = bpy.data.objects.get('_shadow_ground')
    if not ground:
        me = bpy.data.meshes.new('_shadow_ground')
        me.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
        ground = bpy.data.objects.new('_shadow_ground', me)
        rig.objects.link(ground)
    ground.is_shadow_catcher = True
    return cam, ground


def frame(cam, w, h, view, foot):
    """w x h pixels; the ground point under the model sits `foot` of the way down the picture."""
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    cam.data.ortho_scale = view
    cam.data.sensor_fit = 'AUTO'
    big = max(w, h)
    # shift so world origin lands at (centre x, foot of the height)
    cam.data.shift_x = 0
    cam.data.shift_y = (foot - 0.5) * h / big


def render_to(path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def load_px(path):
    im = bpy.data.images.load(path, check_existing=False)
    w, h = im.size
    px = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    px = px.reshape(h, w, 4)
    px[px[:, :, 3] < 0.06] = 0          # drop the faint haze the shadow ground picks up from the sky
    return w, h, px


def save_sheet(path, cells, cols, rows):
    """cells[row][col] = file; row 0 is the top row of the sheet."""
    w, h, _ = load_px(cells[0][0])
    W, H = w * cols, h * rows
    out = np.zeros((H, W, 4), dtype=np.float32)
    for r in range(rows):
        for c in range(cols):
            _, _, px = load_px(cells[r][c])
            y0 = (rows - 1 - r) * h            # Blender images start at the bottom
            out[y0:y0 + h, c * w:(c + 1) * w] = px
    im = bpy.data.images.new(os.path.basename(path), W, H, alpha=True)
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()
    bpy.data.images.remove(im)
    print('saved', path)


def roots(coll):
    objs = set(coll.all_objects)
    return [o for o in objs if o.parent not in objs]


def spin(objs, deg):
    """turn objects around the world origin, return a function that undoes it"""
    m0 = {o: o.matrix_world.copy() for o in objs}
    R = Matrix.Rotation(math.radians(deg), 4, 'Z')
    for o in objs:
        o.matrix_world = R @ m0[o]
    def undo():
        for o in objs:
            o.matrix_world = m0[o]
    return undo


def walk_frames(coll):
    for o in coll.all_objects:
        ad = o.animation_data
        if o.type == 'ARMATURE' and ad and ad.action:
            a, b = ad.action.frame_range
            return [round(a + i * (b - a) / 4) for i in range(4)]
    a, b = scene.frame_start, scene.frame_end
    return [round(a + i * (b - a + 1) / 4) for i in range(4)]


# facing for each sheet row, as a turn from facing the camera (-Y)
CHAR_ROWS = [45, -45, 135, 225]    # SE, SW, NE, NW


def do_char(coll, name, cam, ground):
    ground.hide_render = False
    frame(cam, 80 * RES, 104 * RES, CHAR_VIEW, 0.95)
    frames = walk_frames(coll)
    cells = []
    for r, turn in enumerate(CHAR_ROWS):
        undo = spin(roots(coll), turn)
        row = []
        for c, f in enumerate(frames):
            scene.frame_set(f)
            p = os.path.join(TMP, f'{name}_{r}{c}.png')
            render_to(p)
            row.append(p)
        undo()
        cells.append(row)
    save_sheet(os.path.join(OUT, name + '.png'), cells, 4, 4)


def do_turret(coll, name, cam, ground):
    ground.hide_render = True          # the game draws the turret's shadow itself
    frame(cam, 116 * RES, 198 * RES, TURRET_VIEW, 0.80)   # the game finds the ground line from the base image
    rs = roots(coll)
    head = [o for o in rs if o.name.lower().startswith('head')]
    base = [o for o in rs if o not in head]
    if not head:
        print('!! ' + coll.name + ': no objects named head..., skipped'); return
    def show(objs, on):
        for o in objs:
            for x in [o] + list(o.children_recursive):
                x.hide_render = not on
    show(head, False); show(base, True)
    p = os.path.join(TMP, name + '_base.png'); render_to(p)
    save_sheet(os.path.join(OUT, name + '_base.png'), [[p]], 1, 1)
    show(head, True); show(base, False)
    row = []
    for k in range(16):                 # frame k aims 22.5 degrees further round, clockwise on screen
        undo = spin(head, -22.5 * k)
        p = os.path.join(TMP, f'{name}_rot{k}.png'); render_to(p); row.append(p)
        undo()
    show(base, True)
    save_sheet(os.path.join(OUT, name + '_rot.png'), [row], 16, 1)


def do_still(coll, name, cam, ground):
    ground.hide_render = False
    frame(cam, 128 * RES, 128 * RES, STILL_VIEW, 246 / 256)
    p = os.path.join(TMP, name + '.png'); render_to(p)
    save_sheet(os.path.join(OUT, name + '.png'), [[p]], 1, 1)


def main():
    setup_render()
    cam, ground = make_rig()
    jobs = [c for c in scene.collection.children if c.name.startswith(('ch_', 'kt_', 'art_'))]
    if not jobs:
        print('No ch_ / kt_ / art_ collections found - see the instructions at the top of this script.'); return
    saved = {c: c.hide_render for c in jobs}
    for c in jobs:
        for o in jobs:
            o.hide_render = o is not c
        if c.name.startswith('ch_'):
            do_char(c, c.name, cam, ground)
        elif c.name.startswith('kt_'):
            do_turret(c, c.name, cam, ground)
        else:
            do_still(c, c.name[4:], cam, ground)
    for c, v in saved.items():
        c.hide_render = v
    print('Done: images are in', OUT)


main()
