# builds the commander, lieutenant and elite sheets from the green soldier sheet by recolouring it
# helmet = the top of each 80x104 frame; uniform = every other green pixel; skin, gun, boots stay as they are
from PIL import Image
import colorsys
src = Image.open('art/ch_soldier1.png').convert('RGBA')
LOOKS = {   # name: (helmet colour, uniform colour, helmet height)
  'commander': ((52, 38, 30), (58, 60, 68), 27),     # black uniform, short dark hair (the beret is drawn on top in game)
  'lt':        ((70, 48, 30), (40, 60, 120), 27),     # navy uniform, brown hair (the officer's cap is drawn on top in game)
  'elite':     ((40, 40, 46), (215, 220, 228), 27),   # arctic white uniform, black helmet
}
for name, (hc, uc, hh) in LOOKS.items():
    im = src.copy(); px = im.load(); W, H = im.size
    for y in range(H):
        fy = y % 104
        for x in range(W):
            r, g, b, a = px[x, y]
            if a < 10: continue
            h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if not (0.17 < h < 0.45 and s > 0.12): continue      # only the green
            tgt = hc if fy < hh else uc
            k = min(1.6, l / 0.36)                                # keep the shading
            px[x, y] = (min(255, int(tgt[0] * k)), min(255, int(tgt[1] * k)), min(255, int(tgt[2] * k)), a)
    im.save('art/ch_%s.png' % name)
