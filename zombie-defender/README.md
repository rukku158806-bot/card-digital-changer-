# Last Gate Defender

Offline zombie survival game for phones (portrait). Start alone in a ruined camp, build your base, and win each region by destroying 20 nests and killing the Mutant King. Keep supplies coming in, or the squad gets weaker. The LT runs the squad, the building orders and the missions unless you take over; Sergeant Stone guards the base. Progress is saved on the device.

## Play on your phone
1. Host this folder on any static host (for example GitHub Pages: repo Settings → Pages → deploy from this branch, then open `/zombie-defender/`).
2. Open it once in Chrome (Android) or Safari (iPhone).
3. Tap **Add to Home screen / Install app**. It now opens full-screen like an app and works with no internet: everything is cached on the first visit.

You can also copy the folder to the phone and open `index.html`. The game runs that way, but it won't install as an app.

## Controls
- Drag anywhere: walk (you shoot by yourself)
- Stand on a glowing pad to build
- Tap the LT for squad orders, a vehicle for its orders, the nest counter for missions, and the house for your HQ

## Vehicles, towers and buildings
They are drawn from 3D models by `tools/army_sprites/render.py`. Change a model in `vehicles.js`, run the script, and the pictures in `art/` are made again.

## Credits
Art by Kenney (www.kenney.nl), CC0. Sounds are generated in code.

## Android APK
`android/` is a small WebView app that bundles this folder and runs fully offline. GitHub Actions (`.github/workflows/android-apk.yml`) builds it on every push and publishes the `.apk` as a pre-release on the repo's **Releases** page. On the phone: download the `.apk`, open it, and allow "Install unknown apps" when asked.
