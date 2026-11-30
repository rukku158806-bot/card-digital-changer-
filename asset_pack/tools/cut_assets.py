# Cut every object from the sheet into a 256x256 transparent PNG with a matte against
# an estimated background, colour decontamination, and neighbour-fragment removal.
import sys, os, json, numpy as np
from PIL import Image
from scipy import ndimage as nd
sys.path.insert(0, os.path.dirname(__file__))
from catalog import A
src, out = sys.argv[1], sys.argv[2]
img = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
H, W, _ = img.shape
gray = img.mean(-1)
# --- background model (normalised convolution, ignoring detailed/foreground pixels) ---
std = np.sqrt(np.maximum(nd.uniform_filter(gray**2, 7) - nd.uniform_filter(gray, 7)**2, 0))
bg = np.stack([nd.gaussian_filter(img[..., c], 30) for c in range(3)], -1)
for it, (th, dil) in enumerate([(60, 6), (45, 10), (38, 14)]):
    diff = np.abs(img - bg).sum(-1)
    fg = (diff > th) | (std > 12)
    fg = nd.binary_dilation(nd.binary_closing(fg, iterations=3), iterations=dil)
    wgt = (~fg).astype(np.float32)
    ws = nd.gaussian_filter(wgt, 28) + 1e-4
    bg = np.stack([nd.gaussian_filter(img[..., c] * wgt, 28) / ws for c in range(3)], -1)
    # where no background samples are nearby, fall back to a wider blur
    far = ws < 0.05
    if far.any():
        wide = np.stack([nd.gaussian_filter(img[..., c] * wgt, 70) / (nd.gaussian_filter(wgt, 70) + 1e-4) for c in range(3)], -1)
        bg[far] = wide[far]
np.save(os.path.join(out, '_bg.npy'), bg) if os.environ.get('SAVE_BG') else None
diff = np.sqrt(((img - bg) ** 2).sum(-1))
meta = {}
LO = {'sp_drone_swarm': 52, 'sp_emp_blast': 40, 'sp_nuke': 34, 'fx_explosion': 34, 'ut_power_up': 34, 'fx_energy_blast': 30, 'sp_orbital_strike': 30, 'tr_dirt_tile': 22, 'tr_sand_tile': 30, 'tr_sand_tile_2': 30, 'tr_grass': 30, 'fx_fire': 32}
SOLID = {'tr_road', 'tr_metal_pad', 'tr_helipad', 'tr_dirt_tile', 'tr_sand_tile', 'tr_sand_tile_2', 'tr_snow_tile', 'tr_pond', 'tr_water', 'ut_health_pack', 'ut_ammo_crate', 'struct_wall', 'struct_bunker', 'tr_crater'}
def border_fill(c):
    # harmonic fill of the crop interior from its border pixels (multi-scale Jacobi)
    hh, ww, _ = c.shape
    f = 4
    small = np.asarray(Image.fromarray(c.astype(np.uint8)).resize((max(4, ww // f), max(4, hh // f)), Image.BILINEAR)).astype(np.float32)
    sh, sw, _ = small.shape
    u = np.empty_like(small); u[:] = small.reshape(-1, 3).mean(0)
    mask = np.zeros((sh, sw), bool); mask[0, :] = mask[-1, :] = mask[:, 0] = mask[:, -1] = True
    u[mask] = small[mask]
    for _ in range(900):
        un = (np.roll(u, 1, 0) + np.roll(u, -1, 0) + np.roll(u, 1, 1) + np.roll(u, -1, 1)) / 4
        un[mask] = small[mask]
        u = un
    return np.asarray(Image.fromarray(np.clip(u, 0, 255).astype(np.uint8)).resize((ww, hh), Image.BILINEAR)).astype(np.float32)
for item in A:
    name, folder, disp, (x0, y0, x1, y1) = item[:4]
    excl = item[4] if len(item) > 4 else []
    crop = img[y0:y1, x0:x1]; s = std[y0:y1, x0:x1]
    cb = border_fill(crop)                                 # background behind the object, filled in from the crop edges
    cg = bg[y0:y1, x0:x1]
    d = np.minimum(np.sqrt(((crop - cb) ** 2).sum(-1)), diff[y0:y1, x0:x1] * 1.15)
    a = np.clip((d - LO.get(name, 26)) / 34, 0, 1)
    a = np.maximum(a, np.clip((s - 12) / 18, 0, 1) * (d > 16))
    hh, ww = a.shape
    yy, xx = np.mgrid[0:hh, 0:ww]
    edge = np.minimum.reduce([xx, yy, ww - 1 - xx, hh - 1 - yy]).astype(np.float32)
    a *= np.clip(edge / 5, 0, 1)
    for ex in excl:
        ex0, ey0, ex1, ey1 = ex
        m = np.ones_like(a); m[max(0, ey0 - y0):ey1 - y0, max(0, ex0 - x0):ex1 - x0] = 0
        a *= nd.gaussian_filter(m, 6) * m
    if name in SOLID:   # flat solid objects: everything inside the outline is opaque
        outline = nd.binary_fill_holes(nd.binary_closing(a > 0.25, iterations=6))
        outline = nd.binary_opening(outline, iterations=2)
        a = np.where(outline, 1.0, a * 0.3)
    core = nd.binary_fill_holes(nd.binary_closing(a > 0.5, iterations=2))
    lab, n = nd.label(nd.binary_dilation(core, iterations=2))
    keep = np.zeros_like(core)
    if n:
        sizes = nd.sum(np.ones_like(lab), lab, range(1, n + 1))
        big = sizes.max()
        hh, ww = core.shape
        for i, sz in enumerate(sizes, 1):
            comp = lab == i
            ys, xs = np.nonzero(comp)
            touches_side = xs.min() <= 1 or xs.max() >= ww - 2 or ys.min() <= 1 or ys.max() >= hh - 2
            if sz == big or (sz > 0.04 * big and not (touches_side and sz < 0.35 * big)) or (sz > 80 and not touches_side):
                keep |= comp
    keep = nd.binary_dilation(keep, iterations=3)
    a = a * nd.gaussian_filter(keep.astype(np.float32), 1.0)
    a = np.where(core & keep, np.maximum(a, 1.0), a)
    a = nd.gaussian_filter(a, 0.6)
    a = np.clip(a, 0, 1)
    # colour decontamination: remove the background colour that bled into soft edges
    aa = np.maximum(a, 0.05)[..., None]
    col = np.clip((crop - (1 - aa) * cb) / aa, 0, 255)
    col = np.where(a[..., None] > 0.85, crop, col)
    rgba = np.dstack([col, a * 255]).astype(np.uint8)
    im = Image.fromarray(rgba, 'RGBA')
    bb = im.getbbox()
    im = im.crop(bb)
    # fit into 256x256 with transparent padding; never upscale
    sc = min(1.0, 236 / max(im.size))
    if sc < 1: im = im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
    canvas = Image.new('RGBA', (256, 256))
    ground = folder in ('Defense_Towers', 'Base_Structures', 'Military_Units', 'Utility') or name in ('sp_repair_drone', 'sp_supply_drop', 'tr_trees', 'tr_tree', 'tr_rocks', 'tr_rubble', 'tr_mountain', 'fx_fire', 'fx_smoke', 'fx_explosion', 'sp_nuke', 'sp_missile_strike', 'sp_emp_blast', 'sp_orbital_strike', 'fx_energy_blast', 'fx_missile_trail', 'tr_bushes', 'tr_grass')
    px = (256 - im.width) // 2
    py = 246 - im.height if ground else (256 - im.height) // 2
    canvas.alpha_composite(im, (px, py))
    os.makedirs(os.path.join(out, folder), exist_ok=True)
    canvas.save(os.path.join(out, folder, name + '.png'), optimize=True)
    meta[name] = {'folder': folder, 'name': disp, 'src_box': [x0, y0, x1, y1], 'content_box': [px, py, px + im.width, py + im.height],
                  'origin': [128, 246] if ground else [128, 128], 'origin_kind': 'bottom_center' if ground else 'center', 'scale_from_sheet': round(sc, 3)}
json.dump(meta, open(os.path.join(out, '_cut_meta.json'), 'w'), indent=1)
print(len(meta), 'assets cut')
