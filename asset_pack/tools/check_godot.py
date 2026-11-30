"""Static checks on the generated Godot 4 files (run from asset_pack/): paths exist, ids resolve,
load_steps add up, polygons and frame counts match manifest.json."""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
m = json.load(open(os.path.join(ROOT, 'manifest.json')))
problems, checked = [], 0
def res_path(p): return os.path.join(ROOT, p.replace('res://asset_pack/', ''))
for a in m['assets']:
    files = [a['godot_scene'], a['godot_shape']] + ([a['godot_spriteframes']] if 'godot_spriteframes' in a else [])
    for rel in files:
        txt = open(os.path.join(ROOT, rel)).read(); checked += 1
        head = re.match(r'\[(gd_scene|gd_resource)( type="(\w+)")?( load_steps=(\d+))? format=3\]', txt)
        if not head: problems.append(f'{rel}: bad header'); continue
        ext = dict(re.findall(r'\[ext_resource type="\w+" path="([^"]+)" id="([^"]+)"\]', txt))
        ext_ids = set(re.findall(r'\[ext_resource [^\]]*id="([^"]+)"\]', txt))
        sub_ids = set(re.findall(r'\[sub_resource [^\]]*id="([^"]+)"\]', txt))
        for p in ext:
            if not os.path.exists(res_path(p)): problems.append(f'{rel}: missing file {p}')
        for used in re.findall(r'ExtResource\("([^"]+)"\)', txt):
            if used not in ext_ids: problems.append(f'{rel}: undefined ExtResource {used}')
        for used in re.findall(r'SubResource\("([^"]+)"\)', txt):
            if used not in sub_ids: problems.append(f'{rel}: undefined SubResource {used}')
        if head.group(5) and int(head.group(5)) != len(ext_ids) + len(sub_ids) + 1:
            problems.append(f'{rel}: load_steps {head.group(5)} != {len(ext_ids) + len(sub_ids) + 1}')
        if txt.count('[') != txt.count(']') or txt.count('{') != txt.count('}') or txt.count('(') != txt.count(')'):
            problems.append(f'{rel}: unbalanced brackets')
        for arr in re.findall(r'PackedVector2Array\(([^)]*)\)', txt):
            nums = [float(v) for v in arr.split(',')]
            if len(nums) % 2 or len(nums) < 6: problems.append(f'{rel}: bad polygon')
        if rel.endswith('_frames.tres'):
            for an, info in a['animations'].items():
                n = len(re.findall(rf'id="AtlasTexture_{an}_\d+"', txt))
                if n != info['frame_count']: problems.append(f'{rel}: {an} has {n} frames, manifest says {info["frame_count"]}')
                if f'"name": &"{an}"' not in txt: problems.append(f'{rel}: animation {an} missing')
            for an, info in a['animations'].items():
                from PIL import Image
                w, h = Image.open(os.path.join(ROOT, info['sheet'])).size
                if w != 256 * info['frame_count'] or h != 256: problems.append(f'{info["sheet"]}: size {w}x{h}')
                for fr in info['frames']:
                    if not os.path.exists(os.path.join(ROOT, fr)): problems.append(f'missing frame {fr}')
    if not os.path.exists(os.path.join(ROOT, a['file'])): problems.append(f'missing {a["file"]}')
print(f'checked {checked} Godot files for {len(m["assets"])} assets: {len(problems)} problems')
for p in problems[:30]: print(' -', p)
sys.exit(1 if problems else 0)
