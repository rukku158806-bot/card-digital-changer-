"""Copy the in-game art from ../asset_pack into art/ at 192 px per frame (stills + animation sheets).
Run from zombie-defender/:  python3 tools/export_art.py"""
import json, os
from PIL import Image
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.join(os.path.dirname(HERE), 'asset_pack')
OUT = os.path.join(HERE, 'art')
FS = 192
USE = {  # pack id: animations the game plays
 'tower_gun': ['fire'], 'tower_gatling': ['fire'], 'tower_missile': ['fire'], 'tower_laser': ['fire'], 'tower_tesla': ['fire'],
 'tower_cannon': ['fire'], 'tower_mortar': ['fire'], 'tower_sniper': ['fire'],
 'struct_wall': [], 'struct_gate': [], 'struct_bunker': ['fire'], 'struct_shield_generator': ['idle'], 'ut_radar': ['idle'], 'ut_energy_core': ['idle'],
 'unit_tank': ['fire', 'move'], 'unit_apc': ['fire', 'move'], 'unit_mech': ['fire', 'walk'], 'unit_artillery': ['fire'], 'unit_rocket_launcher': ['fire', 'move'], 'unit_drone': ['hover'],
 'air_fighter_jet': ['fly'], 'air_helicopter': ['fly'], 'air_gunship': ['fly'], 'air_bomber': ['fly'],
 'sp_nuke': ['play'], 'sp_emp_blast': ['play'], 'sp_orbital_strike': ['play'], 'sp_missile_strike': ['play'], 'sp_airstrike': ['play'],
 'sp_repair_drone': ['hover'], 'sp_supply_drop': [],
 'fx_explosion': ['explode'], 'fx_fire': ['burn'], 'fx_missile_trail': [],
 'ut_health_pack': ['idle'], 'ut_ammo_crate': ['idle'], 'ut_power_up': ['idle'], 'ut_money_crate': ['idle'],
 'tr_tree': [], 'tr_trees': [], 'tr_rocks': [], 'tr_bushes': [], 'tr_mountain': [], 'tr_grass': [], 'tr_crater': [], 'tr_rubble': [], 'tr_pond': [], 'tr_water': [],
}
m = {a['id']: a for a in json.load(open(os.path.join(PACK, 'manifest.json')))['assets']}
os.makedirs(OUT, exist_ok=True)
info = {}
for k, anims in USE.items():
    a = m[k]
    Image.open(os.path.join(PACK, a['file'])).resize((FS, FS), Image.LANCZOS).save(os.path.join(OUT, k + '.png'), optimize=True)
    info[k] = {'origin': a['origin'], 'muzzle': a.get('muzzle'), 'box': a['content_box'], 'anims': {}}
    for an in anims:
        v = a['animations'][an]; sh = Image.open(os.path.join(PACK, v['sheet']))
        n = v['frame_count']
        sh.resize((FS * n, FS), Image.LANCZOS).save(os.path.join(OUT, f'{k}_{an}.png'), optimize=True)
        info[k]['anims'][an] = {'n': n, 'fps': v['fps'], 'loop': v['loop']}
open(os.path.join(OUT, 'art.json'), 'w').write(json.dumps(info))
print(len(USE), 'assets exported')
