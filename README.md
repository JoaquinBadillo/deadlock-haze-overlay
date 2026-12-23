# Haze VTuber Overlay for OBS

A lightweight, transparent 3D VTuber Browser Source overlay for OBS Studio using the exported Deadlock **Haze** glTF model (`haze/haze.gltf`).

## Features
- **Lightweight for streaming**: Capped at **30 FPS** by default (configurable `24 / 30 / 60`), `pixelRatio = 1`, and no expensive shadow maps.
- **Transparent background**: Native OBS Browser Source alpha transparency.
- **In-game ability hotkeys**: Press `1` (Sleep Dagger), `2` (Invisibility), `4` (Bullet Dance), or `F` (Parry) to trigger Haze's ability animations and automatically return to idle.
- **Animations**: Curated presets (`Stand Idle`, `Hero Select`, `Hero Emote`, `Hideout Idle`, `Sleep Idle`, etc.) plus access to all 444 exported clips.
- **Framing & Weapons**: `Bust`, `Waist`, and `Full` presets, orbit/zoom controls, and a toggle to hide/show Haze's dual guns.

## Quick Start in OBS Studio

### Option A: Local HTTP Server (Recommended — enables global hotkeys while Deadlock is focused)
Run the included zero-dependency PowerShell server:
```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```
1. In OBS Studio, add a **Browser** source and set the **URL** to `http://localhost:8765/`.
2. Set **Width** to `720` and **Height** to `720` (smaller canvas = even lighter GPU usage; resize in OBS as needed).
3. Check **Shutdown source when not visible** and **Refresh browser when scene becomes active**.
4. Right-click the Browser source -> **Interact**, then click the gear icon (`⚙`) in the top-right (or press `H`) to configure framing and idle animation.
5. While `serve.ps1` is running, pressing `1`, `2`, `4`, or `F` anywhere on Windows (including while **Deadlock** is focused) will trigger Haze's ability animations and return to idle!

### Option B: OBS Local File (No server, browser-focus hotkeys only)
1. In OBS Studio, add a **Browser** source, check **Local file**, and browse to `index.html`.
2. Note: Global hotkeys while Deadlock is focused require Option A (`serve.ps1`).

### URL Parameters
You can lock settings and hide the gear icon completely for stream using URL parameters (or click **Copy OBS URL** in the panel):
- `ui=0` — Hides the gear icon completely
- `preset=bust|waist|full` — Camera framing
- `fps=24|30|60` — Render FPS cap
- `guns=0|1` — Hide or show weapons
- `anim=<clipName>` — Starting animation
