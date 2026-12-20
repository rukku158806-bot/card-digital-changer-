# 3D models for the 3D version (index3d.html)

Drop `.glb` files here and list their names in `models.json`, e.g. `["zombie_walker", "tower_mg", "tree"]`.
`tools/prepare_models.py` (run in Blender) shrinks ComfyUI models, packs Mixamo animations and writes `models.json` for you.
Any name without a file keeps its stand-in shape.

| Name | What | Notes |
|---|---|---|
| zombie_walker, zombie_runner, zombie_brute, zombie_wrecker, zombie_exploder, zombie_spitter, zombie_boss | zombies | animations: walk, run, attack, death |
| soldier, hero | your people | animations: idle, walk, run, shoot, death |
| tower_mg, tower_cannon, tower_gun, tower_laser, tower_missile, tower_tesla | turrets | the turning part is an object named `head...`; `gun` towers use `tower_mg` when there is no `tower_gun` |
| hq, barracks, nest | buildings | |
| tree, bush, rock | scenery | |

Models face +Z (Blender front view / Mixamo default). Keep characters at 3-5k triangles and textures at 1024 px.

The current models were made on the laptop with `tools/comfy_pipeline/` (Z-Image Turbo text->image, TRELLIS.2 image->3D in ComfyUI, then `finish.py` in Blender; the coin is modelled by `coin.py`).
