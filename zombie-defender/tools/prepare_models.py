"""
Last Gate Defender - get ComfyUI / Mixamo models ready for the 3D game
======================================================================
Run in Blender 3.6+ (Scripting tab -> open this file -> set MODE and the folders -> Run Script),
or headless:  blender --background --python prepare_models.py

MODE = 'for_mixamo'
    Every .glb in IN_DIR (straight from ComfyUI) is shrunk to MAX_FACES triangles and saved as .fbx
    in OUT_DIR, ready to upload to mixamo.com (Mixamo does not take .glb).
    In Mixamo: auto-rig it, then download the animations you want:
      - the FIRST one "With Skin", every other one "Without Skin"; tick "In Place" for walk/run.
      - name the files after the action: Walk.fbx, Run.fbx, Attack.fbx, Death.fbx, Idle.fbx, Shoot.fbx
    Put each character's files in its own folder named after the game character, e.g.
      mixamo/zombie_walker/Walk.fbx, mixamo/zombie_walker/Attack.fbx, mixamo/zombie_walker/Death.fbx

MODE = 'pack'
    Every sub-folder of IN_DIR (e.g. mixamo/zombie_walker/) becomes one animated GLB in GAME_MODELS
    (zombie_walker.glb) holding all its animations, each named after its file.

MODE = 'static'
    Every .glb in IN_DIR (towers, HQ, trees, rocks, nest, barracks) is shrunk to MAX_FACES and copied to
    GAME_MODELS. Turrets: the part that turns must be a separate object named head... (split it in
    Edit Mode with P -> Separate -> Selection, then rename it) - do that before running this.

Every mode then rewrites GAME_MODELS/models.json so the game knows which models exist.

Game names: zombie_walker, zombie_runner, zombie_brute, zombie_wrecker, zombie_exploder, zombie_spitter,
zombie_boss, soldier, hero, tower_mg, tower_cannon, tower_gun, tower_laser, tower_missile, tower_tesla,
hq, barracks, nest, tree, bush, rock.
"""
import bpy, os, json

# ---------------- SETTINGS ----------------
MODE = 'static'                 # 'for_mixamo', 'pack' or 'static'
IN_DIR = '//comfyui_out/'       # '//' = next to the .blend file (or the current folder when headless)
OUT_DIR = '//for_mixamo/'
GAME_MODELS = '//models/'       # copy this folder into zombie-defender/models/
MAX_FACES = 5000                # characters 3000-5000; towers/buildings 10000-20000
TEXTURE_SIZE = 1024             # textures are shrunk to this
# ------------------------------------------

def path(p):
    p = bpy.path.abspath(p) if bpy.data.filepath else p.replace('//', os.getcwd() + '/')
    return os.path.normpath(p)

def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def meshes():
    return [o for o in bpy.data.objects if o.type == 'MESH']

def shrink():
    total = sum(len(o.data.polygons) for o in meshes())
    if total > MAX_FACES:
        r = MAX_FACES / total
        for o in meshes():
            m = o.modifiers.new('shrink', 'DECIMATE'); m.ratio = r
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=m.name)
    for im in bpy.data.images:
        if im.size[0] > TEXTURE_SIZE or im.size[1] > TEXTURE_SIZE:
            s = TEXTURE_SIZE / max(im.size)
            im.scale(max(1, int(im.size[0] * s)), max(1, int(im.size[1] * s)))
            im.pack()
    print('  faces: %d -> %d' % (total, sum(len(o.data.polygons) for o in meshes())))

def export_glb(file):
    bpy.ops.export_scene.gltf(filepath=file, export_format='GLB', export_animations=True)
    print('  saved', file)

def write_list():
    d = path(GAME_MODELS)
    if not os.path.isdir(d): return
    names = sorted(f[:-4] for f in os.listdir(d) if f.endswith('.glb'))
    json.dump(names, open(os.path.join(d, 'models.json'), 'w'))
    print('models.json:', names)

def for_mixamo():
    src, dst = path(IN_DIR), path(OUT_DIR); os.makedirs(dst, exist_ok=True)
    for f in sorted(os.listdir(src)):
        if not f.lower().endswith('.glb'): continue
        print(f); clear()
        bpy.ops.import_scene.gltf(filepath=os.path.join(src, f))
        shrink()
        bpy.ops.export_scene.fbx(filepath=os.path.join(dst, f[:-4] + '.fbx'), path_mode='COPY', embed_textures=True, object_types={'MESH', 'EMPTY'})

def pack():
    src, dst = path(IN_DIR), path(GAME_MODELS); os.makedirs(dst, exist_ok=True)
    for name in sorted(os.listdir(src)):
        folder = os.path.join(src, name)
        if not os.path.isdir(folder): continue
        files = sorted(f for f in os.listdir(folder) if f.lower().endswith('.fbx'))
        if not files: continue
        print(name, files); clear()
        main = None
        # the file that has the skin first
        files.sort(key=lambda f: 0 if 'skin' in f.lower() or 'char' in f.lower() else 1)
        for f in files:
            before = set(bpy.data.objects)
            bpy.ops.import_scene.fbx(filepath=os.path.join(folder, f), automatic_bone_orientation=False)
            new = [o for o in bpy.data.objects if o not in before]
            arm = next((o for o in new if o.type == 'ARMATURE'), None)
            if not arm: continue
            act = arm.animation_data.action if arm.animation_data else None
            if act:
                act.name = os.path.splitext(f)[0]
                act.use_fake_user = True
            has_mesh = any(o.type == 'MESH' for o in new)
            if main is None and has_mesh:
                main = arm
            else:
                for o in new:            # keep only the animation from this file
                    bpy.data.objects.remove(o, do_unlink=True)
        if not main:
            print('  !! no file with the character mesh ("With Skin") in', folder); continue
        # every animation becomes its own clip in the glb
        main.animation_data_create()
        for act in bpy.data.actions:
            tr = main.animation_data.nla_tracks.new(); tr.name = act.name
            tr.strips.new(act.name, int(act.frame_range[0]), act)
        main.animation_data.action = None
        shrink()
        export_glb(os.path.join(dst, name + '.glb'))

def static():
    src, dst = path(IN_DIR), path(GAME_MODELS); os.makedirs(dst, exist_ok=True)
    for f in sorted(os.listdir(src)):
        if not f.lower().endswith('.glb'): continue
        print(f); clear()
        bpy.ops.import_scene.gltf(filepath=os.path.join(src, f))
        shrink()
        export_glb(os.path.join(dst, f))

{'for_mixamo': for_mixamo, 'pack': pack, 'static': static}[MODE]()
write_list()
print('Done.')
