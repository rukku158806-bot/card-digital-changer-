You are working on my phone game **Last Gate Defender**. You're running on my laptop, which has **ComfyUI** (with 3D nodes) and **Blender**. Your job is to make the 3D models the game's 3D view needs, add them to the game, and push the result to GitHub so the APK builds.

## Get the game
- Public repo: https://github.com/rukku158806-bot/card-digital-changer-
- Branch: `ccr-168cb65e-wuv2ex`
- Run: `git clone -b ccr-168cb65e-wuv2ex https://github.com/rukku158806-bot/card-digital-changer-.git`
- If cloning fails, unzip `last-gate-defender-game.zip` (I'll give it to you) and work from that.
- The game is in `zombie-defender/`. Read first:
  - `models/README.md`: model names and rules;
  - `tools/prepare_models.py`: the Blender cleanup script;
  - the "Stage 2" block in `render3d.js`: how models are loaded, scaled, animated and aimed.

## Style
- Original game; don't copy any existing game's characters or art.
- Stylized, chunky, mobile-strategy look: clean low-poly, bright readable colours, seen from a tilted top-down camera.
- For image→3D, each source image should show one object, centred, on a plain background.

## Models to make
Use exactly these file names.

**Characters** (humanoid, T-pose or A-pose):
- `zombie_walker`: green-grey skin, ragged clothes.
- `zombie_runner`: thin, fast.
- `zombie_brute`: huge, muscular.
- `zombie_boss`: giant, mutated.
- `soldier`: army gear with a rifle.
- `hero`: a commander in an orange jacket.

**Towers:**
- `tower_mg`: twin machine gun on a round base.
- `tower_laser`
- `tower_missile`

The turret top must be a separate object whose name starts with `head`.

**Structures:**
- `wall`: one short, straight wall segment, long along X.
- `gate`, `gate_electric`
- `hq`: a fortified command building.
- `barracks`
- `nest`: a purple organic zombie hive mound.

**Scenery and pickups:** `tree` (stylized pine), `bush`, `rock`, `coin` (a gold coin).

## Steps
1. **ComfyUI:**
   - Find it (API usually `http://127.0.0.1:8188`; start it if it isn't running).
   - Check which 3D nodes are installed (Hunyuan3D-2, TRELLIS, …) via `/object_info`.
   - For each model, do text→image, then image→3D, saving a textured `.glb`.
   - Look at each result and redo bad ones.
2. **Blender:**
   - Static models: run `tools/prepare_models.py` with `MODE='static'` (edit its settings block). This decimates to about 5,000 faces, uses 1024 textures, and writes to `zombie-defender/models/`.
   - Towers: split the turret into an object named `head…` first.
   - Wall: make sure it runs along X.
3. **Characters:**
   - Run `MODE='for_mixamo'` to export FBX files.
   - Then **stop and ask me** to upload them to mixamo.com and download the clips, one folder per character:
     - zombies: walk, run, attack, death;
     - soldier and hero: idle, walk, run, shoot, death;
     - FBX, with skin on the first file and without skin on the rest.
   - Then run `MODE='pack'` to make one animated `.glb` each.
   - If I say skip Mixamo, ship them static.
4. **Register:** list every model name in `zombie-defender/models/models.json`.
5. **Test:**
   - Run `python -m http.server` in `zombie-defender/`.
   - Open `http://localhost:8000/index3d.html?test` and play.
   - Check size, facing (characters face +Z), standing on the ground, and turret heads aiming.
6. **Ship:**
   - Bump `CACHE` in `zombie-defender/sw.js` and add the `.glb` files to its list.
   - Commit and push to `ccr-168cb65e-wuv2ex`.
   - GitHub Actions builds the APK and packs the models in. Tell me the release link (`apk-v1.0.N`).
   - Keep all models together under about 30 MB.
   - If you can't push (no GitHub login), zip `zombie-defender/models/` and tell me where it is, so I can bring it back to my cloud session.

## Done when
- The models are in `models/` and listed in `models.json`.
- They look right in the 3D view.
- The work is pushed (or zipped).
- You tell me which models were made, which failed, and which still need Mixamo.
