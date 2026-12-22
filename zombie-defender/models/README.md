# 3D models for the 3D version (index3d.html)

Drop `.glb` files here and list their names in `models.json`, e.g. `["zombie_walker", "tower_mg", "tree"]`.
`tools/prepare_models.py` (run in Blender) shrinks ComfyUI models, packs Mixamo animations and writes `models.json` for you.
Any name without a file keeps its stand-in shape.

| Name | What | Notes |
|---|---|---|
| zombie_walker, zombie_runner, zombie_brute, zombie_wrecker, zombie_exploder, zombie_spitter, zombie_boss, zombie_king | zombies | animations: walk, run, attack, death. `zombie_king` is the Mutant King |
| soldier, hero, lt, elite | your people: soldiers, the commander (you), the lieutenant, base heroes | animations: idle, walk, run, shoot, death |
| tower_mg, tower_cannon, tower_gun, tower_laser, tower_missile, tower_tesla | turrets | the turning part is an object named `head...`; `gun` towers use `tower_mg` when there is no `tower_gun` |
| hq, barracks, nest | buildings | |
| tree, bush, rock | scenery | |

Models face +Z (Blender front view / Mixamo default). Keep characters at 3-5k triangles and textures at 1024 px.

The current models were made on the laptop with `tools/comfy_pipeline/` (Z-Image Turbo text->image, TRELLIS.2 image->3D in ComfyUI, then `finish.py` in Blender; the coin is modelled by `coin.py`).

## Making the characters and zombies (on the laptop with ComfyUI running)

Without a model, the 3D view shows each character as its drawn 2D sprite standing in the scene. Every model you add replaces its sprite.

1. `cd tools/comfy_pipeline` and run `python gen.py all hero lt elite soldier zombie_walker zombie_runner zombie_brute zombie_wrecker zombie_exploder zombie_spitter zombie_boss zombie_king`
   (one picture each with Z-Image Turbo, then TRELLIS.2 turns it into a textured GLB; `--seed N` for another take; `LGD_LOW=1` on a 6 GB card).
2. `blender -b -P finish.py -- <names>`: shrinks and sizes them; characters also land in `for_mixamo/` as FBX.
3. On mixamo.com upload each FBX, auto-rig, then download (FBX, "without skin" after the first) into `mixamo/<name>/`:
   - people: Idle, Walk, Run, Shoot (rifle), Death
   - zombies: Zombie Walk, Zombie Run, Zombie Attack, Zombie Death
4. In Blender run `tools/prepare_models.py` with `MODE = 'pack'`: writes `models/<name>.glb` with all clips and updates `models.json`.
5. Commit and push: the 3D page and the APK pick them up.
