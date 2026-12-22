"""Last Gate Defender model pipeline: Z-Image Turbo text->image, then TRELLIS.2 image->3D (textured, decimated GLB).
usage: python gen.py [img|mesh|all] [name ...] [--seed N]
"""
import json, sys, time, urllib.request, os, shutil, random

API = 'http://127.0.0.1:8188'
OUT = r'C:\Users\Trevor\ComfyUI-Shared\output'
INP = r'C:\Users\Trevor\ComfyUI-Installs\pixelartistry\ComfyUI-Easy-Install\ComfyUI\input'
WORK = os.path.dirname(os.path.abspath(__file__))
LOW = os.environ.get('LGD_LOW') == '1'   # skip the 1024 upsample stage (512 shape) - much faster on 6 GB

STYLE = ('stylized 3D game asset render, chunky mobile strategy game style, clean low-poly shapes, '
         'bright saturated readable colors, simple hand-painted textures, single object centered, whole object fully visible, '
         'plain flat light grey background, soft even studio lighting, no shadow on background, no text, no logo')
CHAR = 'full body character, standing straight in A-pose with arms slightly away from body, legs apart, facing the camera, front view, '
OBJ = 'three-quarter view from slightly above, '

M = {
 'zombie_walker': (CHAR + 'a cartoon zombie, green-grey skin, ragged torn shirt and trousers, hunched, empty eyes', 5000),
 'zombie_runner': (CHAR + 'a thin skinny lanky cartoon zombie, long limbs, pale green skin, torn tank top and shorts, athletic', 5000),
 'zombie_brute': (CHAR + 'a big fat bulky cartoon zombie butcher, bald head with stitches, small eyes, pale grey-blue rotting skin, stained brown leather apron over a torn grey shirt, brown boots, huge fists, belly', 5000),
 'zombie_boss': (CHAR + 'a giant grotesque mutated organic zombie monster boss, fleshy red-purple rotting skin, exposed ribs, bone spikes growing from the shoulders, one huge swollen clawed arm, hunched, open jaw with teeth, glowing yellow eyes, ragged loincloth, creature not robot', 6000),
 'zombie_wrecker': (CHAR + 'a stocky cartoon zombie construction worker, torn orange hi-vis vest, cracked yellow hard hat, grey-green skin, carrying a heavy rusty sledgehammer', 5000),
 'zombie_exploder': (CHAR + 'a round swollen bloated cartoon zombie, glowing orange-green pustules all over its belly, stretched torn shirt, short legs, about to burst', 5000),
 'zombie_spitter': (CHAR + 'a thin hunched cartoon zombie with a long neck and swollen throat sac glowing toxic green, dripping green slime from its mouth, torn lab coat', 5000),
 'zombie_king': (CHAR + 'a huge hulking cartoon mutant zombie king, rotting purple-grey muscles, a crooked rusty iron crown, bone armour plates on shoulders, torn red royal cape, glowing red eyes, giant clawed hands', 7000),
 'soldier': (CHAR + 'a cartoon army soldier in green camouflage fatigues, green helmet, tactical vest, black boots, holding an assault rifle across the chest', 5000),
 'hero': (CHAR + 'a cartoon military commander in a black tactical uniform and vest, red beret with a gold badge, short red cape on his back, black boots, holding an assault rifle, confident hero', 5000),
 'lt': (CHAR + 'a cartoon army lieutenant officer in a navy blue uniform, navy peaked officer cap with a gold band and black visor, gold shoulder boards, brown belt, black boots, holding a pistol, binoculars on his chest', 5000),
 'elite': (CHAR + 'a cartoon elite special forces soldier in white arctic camouflage uniform, black helmet with goggles, white tactical vest, black gloves and boots, holding a heavy assault rifle', 5000),
 'tower_mg': (OBJ + 'a defensive gun tower: a sturdy round stone and concrete tower base with sandbags around its top edge, on top a rotating gunner platform holding a heavy twin machine gun with a curved olive green steel shield plate and two long black barrels pointing forward, ammo boxes, no vehicle, no tank, no tracks', 9000),
 'tower_laser': (OBJ + 'a sci-fi laser defense turret: a round metal base with a rotating turret head on top with a glowing cyan laser emitter barrel pointing forward, white and blue', 9000),
 'tower_missile': (OBJ + 'a missile launcher defense turret: a round armored base with a rotating turret head on top carrying a box pod of four red-tipped rockets pointing forward, dark green and grey', 9000),
 'wall': ('front view, a short straight segment of a fortified defensive wall made of sandbags stacked on concrete blocks, wide and low, long horizontal, ', 3000),
 'gate': ('front view, a flat straight fortified military gate segment, wide and thin: one concrete pillar on the far left, one on the far right, two heavy grey steel doors between them with yellow and black hazard stripes along the top, long horizontal, ', 6000),
 'gate_electric': (OBJ + 'a sci-fi electric security gate, two metal pylons with glowing blue electric coils and crackling energy bars between them, wide', 6000),
 'hq': (OBJ + 'a fortified military command headquarters building, concrete bunker with a radar dish and antenna on the roof, sandbags, a flag, steel door', 10000),
 'barracks': (OBJ + 'a military barracks building, long tent-like hut with green canvas roof, wooden walls, small door, crates beside it', 8000),
 'nest': (OBJ + 'a purple organic alien zombie hive mound, bulbous fleshy pods, glowing magenta holes, slimy tendrils, round', 6000),
 'tree': (OBJ + 'a single stylized pine tree, layered cone-shaped dark green foliage, short brown trunk', 1500),
 'bush': (OBJ + 'a single round stylized leafy green bush, chunky clumps', 1200),
 'rock': (OBJ + 'a single stylized grey boulder rock, chunky faceted', 800),
 'coin': ('front view, a single thick shiny gold coin standing upright on its edge, embossed star in the middle, ', 600),
}

def post(wf):
    try:
        r = urllib.request.urlopen(urllib.request.Request(API + '/prompt', json.dumps({'prompt': wf}).encode(), {'Content-Type': 'application/json'}))
    except urllib.error.HTTPError as e:
        raise RuntimeError(e.read().decode()[:3000])
    return json.load(r)['prompt_id']

def wait(pid, limit=1800):
    t = time.time()
    while time.time() - t < limit:
        h = json.load(urllib.request.urlopen(API + '/history/' + pid))
        if pid in h:
            st = h[pid].get('status', {})
            if st.get('status_str') == 'error':
                raise RuntimeError(json.dumps(st.get('messages'))[-1500:])
            if st.get('completed') or h[pid].get('outputs'):
                return h[pid]
        time.sleep(3)
    raise RuntimeError('timeout')

def img_wf(prompt, seed, name):
    return {
     '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'z_image_turbo_bf16.safetensors', 'weight_dtype': 'default'}},
     '2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'qwen_3_4b.safetensors', 'type': 'lumina2'}},
     '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ae.safetensors'}},
     '4': {'class_type': 'ModelSamplingAuraFlow', 'inputs': {'model': ['1', 0], 'shift': 3.0}},
     '5': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': prompt + ', ' + STYLE}},
     '6': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['5', 0]}},
     '7': {'class_type': 'EmptySD3LatentImage', 'inputs': {'width': 1024, 'height': 1024, 'batch_size': 1}},
     '8': {'class_type': 'KSampler', 'inputs': {'model': ['4', 0], 'seed': seed, 'steps': 8, 'cfg': 1.0, 'sampler_name': 'res_multistep', 'scheduler': 'simple', 'positive': ['5', 0], 'negative': ['6', 0], 'latent_image': ['7', 0], 'denoise': 1.0}},
     '9': {'class_type': 'VAEDecode', 'inputs': {'samples': ['8', 0], 'vae': ['3', 0]}},
     '10': {'class_type': 'SaveImage', 'inputs': {'images': ['9', 0], 'filename_prefix': 'lgd/img/' + name}},
    }

def mesh_wf(image, faces, seed, name, tex=1024):
    return {
     '1': {'class_type': 'LoadImage', 'inputs': {'image': image}},
     '2': {'class_type': 'LoadBackgroundRemovalModel', 'inputs': {'bg_removal_name': 'birefnet.safetensors'}},
     '3': {'class_type': 'RemoveBackground', 'inputs': {'bg_removal_model': ['2', 0], 'image': ['1', 0]}},
     '4': {'class_type': 'ImageCropToMask', 'inputs': {'images': ['1', 0], 'masks': ['3', 0], 'width': 1024, 'height': 1024, 'pad_factor': 1.0, 'grow_mask': 0, 'background': '#000000'}},
     '5': {'class_type': 'CLIPVisionLoader', 'inputs': {'clip_name': 'dino_v3_vit_l.safetensors'}},
     '6': {'class_type': 'Trellis2Conditioning', 'inputs': {'clip_vision_model': ['5', 0], 'image': ['4', 0]}},
     '7': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'trellis_2_int8_convrot.safetensors', 'weight_dtype': 'default'}},
     '8': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'trellis_2_shape_vae_bf16.safetensors'}},
     '9': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'trellis_2_texture_vae_bf16.safetensors'}},
     '10': {'class_type': 'CFGOverride', 'inputs': {'model': ['7', 0], 'cfg': 1.0, 'start_percent': 0.667, 'end_percent': 1.0}},
     '11': {'class_type': 'RescaleCFG', 'inputs': {'model': ['10', 0], 'multiplier': 0.7}},
     '12': {'class_type': 'ModelSamplingSD3', 'inputs': {'model': ['11', 0], 'shift': 5.0}},
     '13': {'class_type': 'EmptyTrellis2LatentStructure', 'inputs': {'batch_size': 1}},
     '14': {'class_type': 'KSampler', 'inputs': {'model': ['12', 0], 'seed': seed, 'steps': 12, 'cfg': 7.5, 'sampler_name': 'euler', 'scheduler': 'normal', 'positive': ['6', 0], 'negative': ['6', 1], 'latent_image': ['13', 0], 'denoise': 1.0}},
     '15': {'class_type': 'VaeDecodeStructureTrellis2', 'inputs': {'samples': ['14', 0], 'vae': ['8', 0], 'resolution': '32'}},
     '16': {'class_type': 'Trellis2ShapeStage', 'inputs': {'positive': ['6', 0], 'negative': ['6', 1], 'voxel': ['15', 0]}},
     '17': {'class_type': 'CFGOverride', 'inputs': {'model': ['7', 0], 'cfg': 1.0, 'start_percent': 0.769, 'end_percent': 1.0}},
     '18': {'class_type': 'RescaleCFG', 'inputs': {'model': ['17', 0], 'multiplier': 0.5}},
     '19': {'class_type': 'KSampler', 'inputs': {'model': ['18', 0], 'seed': seed, 'steps': 20, 'cfg': 7.5, 'sampler_name': 'euler', 'scheduler': 'normal', 'positive': ['16', 0], 'negative': ['16', 1], 'latent_image': ['16', 2], 'denoise': 1.0}},
     '20': {'class_type': 'Trellis2UpsampleStage', 'inputs': {'positive': ['16', 0], 'negative': ['16', 1], 'shape_latent': ['19', 0], 'vae': ['8', 0], 'target_resolution': 1024}},
     '21': {'class_type': 'KSampler', 'inputs': {'model': ['18', 0], 'seed': seed, 'steps': 12, 'cfg': 7.5, 'sampler_name': 'euler', 'scheduler': 'simple', 'positive': ['20', 0], 'negative': ['20', 1], 'latent_image': ['20', 2], 'denoise': 1.0}},
     '22': {'class_type': 'VaeDecodeShapeTrellis', 'inputs': {'samples': ['21', 0], 'vae': ['8', 0]}},
     '23': {'class_type': 'Trellis2TextureStage', 'inputs': {'positive': ['20', 0], 'negative': ['20', 1], 'shape_latent': ['21', 0]}},
     '24': {'class_type': 'KSampler', 'inputs': {'model': ['7', 0], 'seed': seed, 'steps': 12, 'cfg': 1.0, 'sampler_name': 'euler', 'scheduler': 'normal', 'positive': ['23', 0], 'negative': ['23', 1], 'latent_image': ['23', 2], 'denoise': 1.0}},
     '25': {'class_type': 'VaeDecodeTextureTrellis', 'inputs': {'samples': ['24', 0], 'vae': ['9', 0], 'shape_subdivides': ['22', 1]}},
     **({} if not LOW else {
       '22': {'class_type': 'VaeDecodeShapeTrellis', 'inputs': {'samples': ['19', 0], 'vae': ['8', 0]}},
       '23': {'class_type': 'Trellis2TextureStage', 'inputs': {'positive': ['16', 0], 'negative': ['16', 1], 'shape_latent': ['19', 0]}},
     }),
     '26': {'class_type': 'RemeshMesh', 'inputs': {'mesh': ['22', 0], 'resolution': 384, 'sign_mode': 'solid', 'sign_mode.fill': 20.0, 'sign_mode.qef': False, 'band': 1.0, 'project_back': 0.0, 'fix_poles': False, 'smooth_iters': 0, 'drop_small_components': 0.01, 'precluster_max_verts': 20000000}},
     '27': {'class_type': 'DecimateMesh', 'inputs': {'mesh': ['26', 0], 'target_face_count': faces, 'placement_mode': 'qem', 'placement_mode.line_quadric_weight': 0.0, 'placement_mode.feature_edge_quadric_weight': 0.0, 'placement_mode.feature_edge_min_dihedral_deg': 30.0, 'placement_mode.clamp_v_to_edge': True}},
     '28': {'class_type': 'MeshSmoothNormals', 'inputs': {'mesh': ['27', 0], 'crease_angle': 60.0}},
     '29': {'class_type': 'UnwrapMesh', 'inputs': {'mesh': ['28', 0], 'segmenter': 'pec', 'resolution': tex, 'padding': 2, 'weld_distance': 0.0002}},
     '30': {'class_type': 'BakeTextureFromVoxel', 'inputs': {'mesh': ['29', 0], 'voxel_colors': ['25', 0], 'reference_mesh': ['22', 0], 'texture_size': tex}},
     '31': {'class_type': 'ApplyTextureToMesh', 'inputs': {'mesh': ['29', 0], 'base_color': ['30', 0]}},
     '32': {'class_type': 'SaveGLB', 'inputs': {'mesh': ['31', 0], 'filename_prefix': 'lgd/raw/' + name}},
     '33': {'class_type': 'SaveImage', 'inputs': {'images': ['4', 0], 'filename_prefix': 'lgd/cut/' + name}},
    }

def files(h):
    out = []
    for nid, o in h['outputs'].items():
        for k, v in o.items():
            if isinstance(v, list):
                for f in v:
                    if isinstance(f, dict) and 'filename' in f:
                        out.append(os.path.join(OUT, f.get('subfolder', ''), f['filename']))
    return out

def do_img(name, seed):
    h = wait(post(img_wf(M[name][0], seed, name)), 600)
    f = [x for x in files(h) if x.endswith('.png')][0]
    os.makedirs(os.path.join(WORK, 'img'), exist_ok=True)
    shutil.copy(f, os.path.join(WORK, 'img', name + '.png'))
    print('img', name, f, flush=True)

def do_mesh(name, seed):
    src = os.path.join(WORK, 'img', name + '.png')
    shutil.copy(src, os.path.join(INP, 'lgd_' + name + '.png'))
    t = time.time()
    h = wait(post(mesh_wf('lgd_' + name + '.png', M[name][1], seed, name)), 2400)
    fs = files(h)
    os.makedirs(os.path.join(WORK, 'raw'), exist_ok=True)
    g = [x for x in fs if x.lower().endswith('.glb')]
    if not g:
        import glob
        g = sorted(glob.glob(os.path.join(OUT, 'lgd', 'raw', name + '_*.glb')), key=os.path.getmtime)[-1:]
    if not g: raise RuntimeError('no glb in outputs: %s' % json.dumps(h['outputs'])[:800])
    shutil.copy(g[-1], os.path.join(WORK, 'raw', name + '.glb'))
    print('mesh', name, '%.0fs' % (time.time() - t), os.path.getsize(g[-1]) // 1024, 'KB', flush=True)

if __name__ == '__main__':
    a = sys.argv[1:]
    seed = 1000
    if '--seed' in a:
        i = a.index('--seed'); seed = int(a[i + 1]); del a[i:i + 2]
    mode = a[0]; names = a[1:] or list(M)
    for n in names:
        try:
            if mode in ('img', 'all'): do_img(n, seed)
            if mode in ('mesh', 'all'): do_mesh(n, seed)
        except Exception as e:
            print('FAIL', n, e, flush=True)
