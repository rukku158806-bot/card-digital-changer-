# Sci-Fi Defense Asset Pack

Every object from the supplied reference sheet, cut out as its own transparent game asset, with animations, collision shapes, origins and ready-made Godot 4 scenes. Open `catalog.html` in a browser to see everything, play the animations and show the collision outlines.

**61 assets · 8 folders · 55 animations · 414 frames · 256 × 256 px each**

## Folders

| Folder | Assets |
| --- | --- |
| `Defense_Towers/` | Gun, Missile, Laser, Tesla, Cannon, Mortar, Sniper, Gatling |
| `Base_Structures/` | Wall, Gate, Bunker, Shield Generator |
| `Military_Units/` | Tank, APC, Mech, Artillery, Rocket Launcher, Drone |
| `Air_Support/` | Fighter Jet, Helicopter, Gunship, Bomber |
| `Special_Attacks/` | Airstrike, Missile Strike, Orbital Strike, EMP Blast, Nuke, Drone Swarm, Repair Drone, Supply Drop |
| `Combat_Effects/` | Explosion, Fire, Smoke, Energy Blast (laser), Missile Trail |
| `Utility/` | Health Pack, Ammo Crate, Power Up, Radar, Wall Repair, Money Crate, Energy Core, Upgrade |
| `Terrain/` | Crater, Rubble, Trees, Rocks, Road, Water, Bushes, Grass Tuft, Dirt Patch, Rocky Outcrop, Metal Pad, Helipad, Dirt / Sand / Snow tiles, Pond, Tree |

Each asset has:

| File | What it is |
| --- | --- |
| `<id>.png` | The still sprite: 256 × 256 RGBA, transparent padding, object centred (ground objects stand on y = 246). |
| `<id>_<anim>_sheet.png` | Horizontal sprite sheet, one 256 × 256 frame per cell. |
| `<id>_frames/<anim>_NN.png` | The same frames as individual PNGs. |
| `<id>.tscn` | Godot 4 scene, ready to drag into a level (sprite + collision + metadata). |
| `<id>_frames.tres` | Godot `SpriteFrames` with every animation (plus a `default` still). |
| `<id>_shape.tres` | Godot collision shape on its own (`ConvexPolygonShape2D` or `CircleShape2D`). |

## Animations

| Asset type | Animations |
| --- | --- |
| Towers, Bunker | `fire` (6 frames: recoil + muzzle flash; Tesla arcs, Laser beam, Mortar/Missile smoke), `idle` (6) |
| Tanks, APC, Artillery, Rocket Launcher | `fire` (6), `move` (6) |
| Mech | `fire` (6), `walk` (8) |
| Drone, Drone Swarm, Repair Drone | `hover` (8, rotor glow) |
| Aircraft | `fly` (8: bob + engine glow; spinning rotors on Helicopter and Gunship) |
| Airstrike, Missile Strike, Orbital, EMP, Nuke, Supply Drop | `play` (12: build-up then fade; supply drop falls in) |
| Explosion | `explode` (12) · Fire `burn` (8, loops) · Smoke `rise` (12) · Energy Blast `beam` (8, loops) · Missile Trail `launch` (8) |
| Pickups | `idle` (8: bob + shine) · Upgrade `pulse` (8) |
| Water, Pond | `ripple` (8, loops) |

Frame rates and looping are listed per animation in `manifest.json` and set in the `.tres` files.

## Collision and origins

- **Origin:** ground objects use bottom-centre `(128, 246)`; flying objects, effects and flat tiles use the centre `(128, 128)`. Godot scenes put the node position at the origin.
- **Towers, structures, units, trees, rocks:** a footprint polygon around the base, so things can walk behind the tall parts.
- **Aircraft, tiles, water:** convex hull of the whole sprite.
- **Effects, strikes, pickups:** a circle (blast or pickup radius).
- `manifest.json` also gives the full hull, circle and bounding box for every asset, if you need something else.

Scene root types: towers and structures are `StaticBody2D`; units are `CharacterBody2D`; aircraft, effects, strikes and pickups are `Area2D`; trees and rocks are `StaticBody2D`; walkable terrain is `Area2D` with a `zone` hint in its metadata (`slow` for water, pond, crater and snow; `fast` for road; `landing` for the helipad; `build_pad` for the metal pad).

## Using it in Godot 4

1. Copy this whole folder into your project so it sits at `res://asset_pack/` (keep the folder name).
2. Let Godot import it.
3. Drag any `*.tscn` into a scene. Animated assets use `AnimatedSprite2D`; call `$Sprite.play("fire")` and so on. The animation names are listed above and in `manifest.json`.

If you use another engine, take the sheets and frames together with `manifest.json`, which has every path, frame count, fps, origin and collision shape in pixels.

## How the pack was made

`tools/cut_assets.py` cuts each object from `_source/reference_sheet.png` (box list in `tools/catalog.py`). For each object it models the background, mattes the object against it, removes background colour from soft edges and drops fragments of neighbouring objects. `tools/build_pack.py` builds the animations, collisions, Godot files and manifest. `tools/make_catalog.py` builds the catalogue, and `tools/check_godot.py` checks every Godot file's paths, ids, frame counts and polygons. `_source/` is the original sheet, kept only so the pack can be rebuilt; it isn't a sprite.

Animations are made from each single picture (scale, offset, glow, flash and smoke layers), because the sheet has one pose per object.
