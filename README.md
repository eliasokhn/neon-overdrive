# NEON OVERDRIVE

A browser-based 3D multiplayer light-cycle arena. Every bike lays a solid neon wall; touch any trail and you explode. Create a room, send the link, and friends join instantly as guests. There's nothing to download and no account to create.

## Quick start (local)

```bash
npm install
npm run build      # builds client (dist/client) + server (dist/server.js)
npm start          # http://localhost:3000
```

For development with hot reload, run `npm run dev`. The client is served on :5173 and proxies `/ws` to the server on :3000.

Tests:

```bash
npm test                                   # headless sim tests: trails, maps, 12 bot rounds
PORT=3001 node dist/server.js &            # then:
npx tsx tests/multiplayer.ts ws://localhost:3001/ws   # 4 real WebSocket clients end-to-end
```

## What's in the game

| Area | Implemented |
|---|---|
| Core | WASD/arrows driving, jump (Space), boost (Shift), drifting (S + steer at speed), air control. Hold Space + W/S in the air to flip, or Space + A/D to spin. Mouse-drag/wheel camera. Gamepad support. |
| Trails | Real 3D wall segments: width, height and base elevation are stored per point. Collision runs on the server with exact segment-vs-segment distance plus a vertical overlap test, so you can jump over a trail, drive under one on a bridge, or crash into one on a ramp. Each bike has a finite capacity in meters, and the oldest part fades. Your own trail kills you too. |
| Bikes | 8 classes (Phantom, Titan, Viper, Ghost, Pulse, Nitro, Juggernaut, Spectre). Each has its own procedural 3D model, colors, engine sound, speed, acceleration, handling, hitbox, mass, trail width/height/capacity and a Q ability. The garage has rotatable 3D previews and stat bars. |
| Power-ups | All 12 power-ups, with 4 rarities and distinct icons, colors and sounds. Each one shows a light beam visible from a distance. You can hold one at a time, and active effects show countdown timers. Debuffs can't stack (immunity window), and a shield absorbs one hit or debuff. Spawns are fair: they're spread away from players and other pickups. |
| Maps | **Neon Megacity**: elevated highway ring you can drive under, rooftops, alleys, kickers, a stage and jump pads. **Cyber Foundry**: 3 levels, elevators, sliding shuttles, conveyors, pulsing hazard zones, under-deck tunnels. **Orbital Station**: low gravity, glass bridges, a gap jump, a void fall, and a spire you can drive under. |
| Modes | Last Bike Standing, Team Battle (teammate trails are safe for you), Time Trial (checkpoints, 2 laps, results table), Chaos (faster, 2.5× power-ups, random arena events). Private rooms with custom rules: rounds, power-up rate, speed, trail length, optional bot fill. |
| Multiplayer | Server-authoritative at 30 Hz. Your own bike uses client-side prediction with reconciliation, and other bikes are interpolated. Rooms support 2–12 players, invite links (`/?room=CODE`), public/private visibility, a public room list, quick match, host controls, ready states, ping display, reconnect with session token, late-join spectating, host migration and a live leaderboard. |
| Feel | Bloom, speed blur with chromatic aberration, FOV kick, camera shake, explosions with debris and shockwaves, sparks, a fully procedural audio engine (per-bike engines, SFX, synthwave music) and volume settings. |
| Practice | The same authoritative room runs inside the browser with clearly labelled AI bots. Bots are never used to fake online players. |

## Architecture

```
src/shared/   deterministic game core used by BOTH server and client
  physics.ts    bike controller (ramps, jumps, flips, drift, pads, walls)
  trails.ts     trail storage, spatial hash, 3D segment collision, eraser
  sim.ts        authoritative round: power-ups, abilities, modes, eliminations
  room.ts       lobby/match flow (transport-agnostic)
  maps/         3 maps as data (oriented slabs/ramps = exact collision + render)
server/index.ts Node HTTP (static client + /api/rooms) + WebSocket (/ws)
src/client/   Three.js renderer, HUD/menus (DOM), audio, input, netcode
```

Why these choices instead of the suggested stack:

- **Custom arcade physics instead of Rapier.** Light-cycle collision is segment-vs-wall-ribbon geometry, not rigid bodies. A small deterministic controller runs identically on the server and in client prediction, and it is much cheaper: about 0.2–1 ms per tick for 8 bikes.
- **`ws` + shared simulation instead of Colyseus.** Trails need incremental delta sync with exact global indices, which Colyseus schemas don't express well. One shared `RoomCore` also powers offline practice, so the protocol path is identical online and offline.
- **Vanilla Three.js instead of React Three Fiber.** The game loop mutates hundreds of objects per frame (trails, particles, instanced decor). Imperative Three.js avoids reconciliation overhead, and the menus and HUD are plain, fast DOM.

## Deployment

The server serves the client too, so **one Node host is enough**. The host must support long-lived WebSockets, which rules out serverless functions such as Vercel functions.

### Option A: Render (recommended, free tier available)
1. Push this folder to a GitHub repository.
2. On https://render.com, choose **New → Blueprint** and select the repo. `render.yaml` configures everything: build `npm ci && npm run build`, start `npm start`, health check `/health`.
3. Open `https://<your-service>.onrender.com`, click **PLAY WITH FRIENDS → CREATE ROOM**, then **COPY INVITE LINK**.

The free tier sleeps after about 15 minutes of inactivity, so the first visit then takes around 30 s to wake. Paid instances stay warm.

### Option B: Any Docker host (Fly.io, Railway, a VPS)
```bash
docker build -t neon-overdrive .
docker run -p 3000:3000 neon-overdrive
```
Railway and Fly detect the `Dockerfile` automatically. Expose port 3000; the `PORT` environment variable is honoured.

### Option C: Split hosting (client on Vercel, server elsewhere)
1. Deploy the server (Option A or B). Set `ALLOWED_ORIGINS=https://<your-app>.vercel.app` on it.
2. Import the repo in Vercel. `vercel.json` builds the client only. Set the env var `VITE_SERVER_URL=https://<your-server-host>`.
3. Share the Vercel URL. Room links (`/?room=CODE`) work on either domain.

| Variable | Where | Purpose |
|---|---|---|
| `PORT` | server | Listen port (set by host) |
| `ALLOWED_ORIGINS` | server | Optional comma-separated origins allowed to connect (only for split hosting) |
| `VITE_SERVER_URL` | client build | Server URL when the client is hosted separately |

HTTPS hosts automatically use secure `wss://` connections. No database or accounts are required. Room state lives in server memory, and rooms close 90 s after the last player leaves.

## Known limitations / next steps
- Loops and half-pipes aren't modelled. Vertical play comes from ramps, kickers, jump pads, multi-level decks, bridges and low-gravity gaps.
- Practice AI is deliberately simple and dies easily on Orbital Station.
- A single server instance holds all rooms in memory. Horizontal scaling would need sticky room routing.
