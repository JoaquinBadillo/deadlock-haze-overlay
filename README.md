# Haze OBS Overlay (Astro SSR + Docker)

A lightweight, transparent 3D OBS Browser Source overlay for Deadlock's **Haze** (`public/haze/haze.gltf`), powered by **Astro SSR**, **Three.js**, and an HTTP animation queue API.

## Supported Queued Animations

Requests are queued in FIFO order so currently playing animations finish before the next one begins. After each sequence ends, Haze transitions through `bindpose` and returns to `respawn_countdown_idle`.

| Name | Sequence |
| --- | --- |
| `parry` | `parry` -> `parry_success` |
| `melee` | `melee_quick_1` -> `melee_quick_2` |
| `sleep` | `self_sleep` |
| `zipline` | `zipline_grab` -> `zipline_attached_and_reeling` (3s) -> `zipline_detach` |
| `ultimate` | `ability_bullet_flurry_intro` -> `ability_bullet_flurry` (3s) |
| `slide` | `slide_start` -> `slide_loop` (3s) -> `slide_getup` |
| `death` | `death_static_1` (holds last frame for 0.1s) |

## HTTP API

Trigger any animation via `POST` or `GET`:

```bash
# POST JSON
curl -X POST http://localhost:4321/api/animate \
  -H "Content-Type: application/json" \
  -d '{"animation":"parry"}'

# GET query parameter (handy for Stream Deck / browser / scripts)
curl "http://localhost:4321/api/animate?animation=zipline"
```

Other endpoints:
- `GET /api/animations` — Lists supported animation names and their step sequences.
- `GET /api/events` — Server-Sent Events (SSE) stream used by the OBS Browser Source.
- `GET /api/health` — Health check (`{ "ok": true, "clients": <n> }`).

## Running with Docker (Recommended for Separate Host)

```bash
docker compose up --build -d
```

Or directly with Docker:
```bash
docker build -t haze-obs-overlay .
docker run -d -p 4321:4321 --name haze-obs-overlay haze-obs-overlay
```

## OBS Studio Setup
1. Add a **Browser** source in OBS.
2. Set **URL** to `http://<your-host>:4321/?ui=0` (omit `?ui=0` if you want the hover gear icon to adjust framing/FPS/rim light).
3. Set **Width** to `720` and **Height** to `720`.
4. Right-click -> **Interact** (when `ui=0` is omitted) and press `H` to open the settings panel.
