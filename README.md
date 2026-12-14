# Pragmatic Bomberman 💣

A complete, production-ready **real-time multiplayer Bomberman** game for the browser. It ships as a single TypeScript workspace with a **server-authoritative 20 Hz game engine**, a **60 FPS HTML5 Canvas renderer**, **procedural Web Audio sound effects**, **smart bots**, and a **single-port unified deployment** built for [Render.com](https://render.com).

No sprites. No audio files. No database. One HTTP port serves the built React app, the `/health` check, and the WebSocket game server.

---

## ✨ Features

- **Real-time multiplayer (2–4 players)** — create a room, join by 4-letter code, or Quick Join an open lobby. Share the code with friends on desktop or mobile.
- **Solo play against smart AI bots** — the host can add/remove bots and start a 1-human + bot match instantly.
- **Server-authoritative simulation** — all movement, bombs, chain reactions, power-ups, kills, and sudden-death blocks are computed on the server at **20 ticks/second** (`50 ms` fixed timestep). Clients only send input intentions.
- **Smooth continuous movement** — pixel/sub-tile motion with an auto corner-assist window (`0.35` tiles) that makes corridor turns effortless.
- **Bombs, kicks & chain reactions** — 3.0 s fuses, cross-shaped blasts, crate destruction, instant chain detonations, and kickable bombs once you grab the `KICK` power-up.
- **Four power-ups** — `BOMB_UP`, `FIRE_UP`, `SPEED_UP`, and `KICK`, dropped from destroyed crates at 35% chance.
- **Sudden Death** — with 0:30 left on the 2-minute clock, indestructible steel blocks crash down in a clockwise inward spiral every 1.5 s, crushing anything on the tile.
- **Full match flow** — podium, Kills / Crates Broken / Power-ups / Survived stats, **Play Again** (instant rematch) and **Return to Lobby**.
- **Procedural 2.5D canvas renderer** — checkerboard grass/stone floor, beveled steel walls, wooden crates, pulsing bombs with sparking fuses, layered additive flames, floating power-up badges, cute direction-aware bombers, floating name tags, screen shake, particles, scorch decals, and `+1 FIRE / +1 BOMB` popups. Snapshot interpolation runs at 60 FPS.
- **Zero-asset Web Audio synth** — bomb blips, deep sub-bass explosions, power-up chimes, elimination drops, and victory/defeat fanfares generated entirely with oscillators and filtered noise. Unlocks on the first user gesture; mute preference persists in `localStorage`.
- **Desktop + mobile controls** — `WASD` / arrow keys + `Space` on desktop; a translucent on-screen D-pad + bomb button appears automatically on touch devices and narrow viewports.
- **Render cold-start friendly** — automatic `ws://` / `wss://` URL selection from `window.location`, connection banner with the "may take 20–30s if waking up from sleep" message, exponential backoff reconnection, and a watchdog for half-open wake-up attempts.
- **Memory-safe rooms** — empty/abandoned rooms are garbage-collected after **60 seconds**, pauses when the last human leaves, WebSocket heartbeat terminates dead sockets, and no match history is retained after cleanup.

---

## 🏗 Architecture

```
.
├── shared/
│   ├── constants.ts        # Grid, timings, caps, colors, protocol unions, tile enums
│   └── types.ts            # Entity snapshots, match results, strictly typed WS messages
├── server/
│   ├── index.ts            # Express + HTTP + ws upgrade on the same port, /health, static SPA
│   ├── RoomManager.ts      # Room lifecycle, lobby rules, 20 Hz room loops, host migration, GC
│   ├── validate.ts         # Untrusted WebSocket JSON → typed ClientMessage validation
│   └── game/
│       ├── GameEngine.ts   # Authoritative simulation: movement, bombs, flames, items, clock
│       ├── BotAI.ts        # Danger-map BFS, timed escapes, crate/enemy/power-up goals
│       ├── map.ts          # 15×13 procedural map, 65% crate density, spiral generator
│       └── __tests__/      # Engine + bot AI Vitest suite
├── client/
│   ├── index.html
│   ├── vite.config.ts      # Vite root, /ws + /health dev proxy to 127.0.0.1:3001
│   ├── tailwind.config.cjs
│   └── src/
│       ├── App.tsx
│       ├── screens/        # MenuScreen, LobbyScreen, GameScreen
│       ├── components/     # GameCanvas, TouchControls, ResultsOverlay, lobby/menu UI
│       ├── net/            # useGameSocket (reconnect manager + protocol reducer)
│       ├── audio/sound.ts  # Procedural Web Audio synth
│       └── hooks/          # Touch/narrow viewport detection
├── dist/server/index.js    # esbuild production server bundle (generated)
├── client/dist/            # Vite production static bundle (generated)
├── render.yaml             # Render Blueprint (free single web service)
├── pnpm-workspace.yaml     # pnpm build-script approval for esbuild
└── package.json
```

### Why a single port works everywhere

- **Production:** `node dist/server/index.js` starts one `http.Server`. Express serves `client/dist` static files and `/health`; the same server handles `upgrade` requests on `/ws` with `ws`. Render assigns `PORT`; the server listens on `process.env.PORT || 3001` and `0.0.0.0`.
- **Development:** `pnpm dev` runs `tsx watch server/index.ts` on port `3001` and Vite on `5173`. Vite proxies `/ws` and `/health` to `127.0.0.1:3001`, so the browser always connects to `ws://localhost:5173/ws` and no client URLs are hard-coded.
- **Client URL logic:** `window.location.protocol === 'https:' ? 'wss:' : 'ws:'` + `window.location.host` + `/ws`. The same build works on `localhost`, LAN, Render, or any reverse proxy with WebSocket support.

---

## 🚀 Quick Start (Local)

**Prerequisites:** Node.js **20+** and pnpm (9 or newer; tested with pnpm 10 and 12).

```bash
pnpm install
pnpm dev
```

Open **http://localhost:5173**. The Vite dev server proxies WebSockets and health checks to the game server on `http://localhost:3001`.

### Production build locally

```bash
pnpm install
pnpm build
pnpm start
```

Open **http://localhost:3001**. One port serves the UI, WebSocket traffic, and the health endpoint at **http://localhost:3001/health**.

> If port `3001` is taken, use `PORT=3101 pnpm start` and open `http://localhost:3101`. In dev, the server port is `3001` (matching `client/vite.config.ts`); Vite uses `5173` with `strictPort`.

### Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Runs the game server (`tsx watch`) and Vite client concurrently |
| `pnpm dev:server` | Game server only on port `3001` (`process.env.PORT \|\| 3001`) |
| `pnpm dev:client` | Vite dev server on `5173` with `/ws` proxy |
| `pnpm build` | TypeScript check → Vite client build → esbuild server bundle |
| `pnpm start` | Runs the compiled server: `node dist/server/index.js` |
| `pnpm typecheck` | `tsc --noEmit` across `shared/`, `server/`, `client/` |
| `pnpm test` | Vitest suite (engine, movement, bombs, power-ups, sudden death, bots, rooms) |

---

## 🎮 Gameplay

### Controls

| Platform | Move | Bomb |
| --- | --- | --- |
| Desktop | `W A S D` or `Arrow Keys` (last-pressed direction wins) | `Space` |
| Mobile / Touch | Translucent on-screen D-pad (multi-touch friendly, pointer-captured) | Large round **BOMB** button |

The touch overlay automatically appears on coarse-pointer devices **or** viewports `≤ 820px` wide. The canvas supports snapshot interpolation and touch scrolling around the controls.

### Match rules

- **Arena:** 15×13 tiles. Outer border + alternating steel pillars on even/even cells. Wooden crates fill ~65% of eligible floor cells, leaving guaranteed **3-tile L-shaped safe zones** at all four corner spawns.
- **Movement:** Continuous sub-tile motion at `4.2` tiles/sec. A player who presses a perpendicular direction within `0.35` tiles of a lane center gets smoothly nudged into the corridor. If you press a turn slightly early, you keep moving to the next lane and turn as soon as you enter its window.
- **Bombs:** Snap to the player's current cell center, cap at `maxBombs`, 3.0 s fuse, blast cross up to `blastRadius` tiles. You can walk off your own freshly placed bomb; once clear, it becomes solid to you and everyone else.
- **Kicking:** With `KICK`, walking into a solid bomb sends it sliding (`6` tiles/sec) until it hits a wall, crate, player, or another bomb.
- **Chain reactions:** A flame touching any bomb detonates it immediately in the same tick. Flames stop at indestructible blocks and at the first destructible crate in each direction.
- **Spawn protection:** 2.0 s invulnerability at match start.
- **Power-ups (35% drop chance):**
  - `BOMB_UP` — +1 concurrent bomb (max 6)
  - `FIRE_UP` — +1 blast radius (max 7)
  - `SPEED_UP` — +15% speed per pickup (max 1.8×)
  - `KICK` — kick solid bombs across empty tiles
- **Clock & Sudden Death:** 2:00 match timer. At **0:30 remaining**, Sudden Death starts: one new indestructible block drops immediately and then every **1.5 seconds**, following a clockwise inward spiral from the top-left interior cell. Blocks crush players, bombs, crates, and power-ups on the tile.
- **Winning:** Last bomber standing wins. If all remaining bombers are eliminated on the same tick, the match is a **Draw**. If multiple bombers are still alive when the 2:00 clock expires, the match is recorded as a **timeout Draw** (the results screen shows "Time ran out with multiple bombers still standing").
- **After the match:** Podium + full stats table. The host can hit **Play Again** (requires at least 2 connected players/bots) or **Return to Lobby**; non-hosts wait for the host or leave.

### Power-up legend

| Badge | Name | Effect |
| --- | --- | --- |
| 🔵 Bomb | `BOMB_UP` | +1 bomb at once (cap 6) |
| 🟠 Flame | `FIRE_UP` | +1 blast range (cap 7) |
| 🟡 Bolt | `SPEED_UP` | +15% movement speed (cap 1.8×) |
| 🟢 Boot | `KICK` | Kick solid bombs across the arena |

---

## 🧠 Server Authority & Netcode

### Protocol (`shared/types.ts`)

Client → server messages are a strict discriminated union:

```ts
type ClientMessage =
  | { type: 'create_room'; nickname: string; colorId: PlayerColorId }
  | { type: 'join_room'; roomCode: string; nickname: string; colorId: PlayerColorId }
  | { type: 'quick_join'; nickname: string; colorId: PlayerColorId }
  | { type: 'update_player'; nickname?: string; colorId?: PlayerColorId }
  | { type: 'toggle_ready'; ready: boolean }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId?: string }
  | { type: 'start_game' }
  | { type: 'return_to_lobby' }
  | { type: 'leave_room' }
  | { type: 'input'; seq: number; direction: Direction | null }
  | { type: 'place_bomb' }
  | { type: 'ping'; t: number };
```

Server → client messages:

- `welcome` — assigned `clientId` (also used as the player id in rooms)
- `room_update` — lobby/room snapshot (`code`, `phase`, `hostId`, players, `matchId`, `results`)
- `game_state` — compact authoritative snapshot every 50 ms: tiles, players, bombs, explosions, power-ups, timer flags, and one-tick ephemeral `events`
- `match_over` — winner/draw, reason, full standings & stats
- `error` — validated error codes shown as toasts
- `left_room`, `pong`

### Security & robustness

- All untrusted JSON is validated (`server/validate.ts`); payloads are capped at 8 KB and per-connection token-bucket rate limited.
- Nicknames are sanitized/trimmed and capped at 14 code points; React escapes all text and canvas draws text via `fillText`.
- Inputs carry monotonically increasing sequence numbers; old/replayed inputs are ignored. A client can never move another player, spawn power-ups, set its own stats, or alter timers.
- Colors are unique per room: duplicate requests automatically fall back to a free palette color on join; lobby color changes are rejected if another player already owns that color.
- Host migration: if the host leaves a lobby or match, the next connected human becomes host.
- Mid-match disconnect/leave: the player is eliminated by forfeit, remaining clients receive an event snapshot + updated room; if that leaves one survivor, the match ends immediately. If no humans remain, the room loop stops and the room is deleted after 60 s.
- `/health` returns JSON with `status: "ok"`, uptime, room counts, active games, and socket counts for Render health checks.

### Bot AI (`server/game/BotAI.ts`)

- Builds a per-tile **danger time map** from active bombs, chain-reaction fuse propagation, and active explosions.
- **Timed escape BFS:** finds the shortest route to a permanently safe tile, allowing the bot to sprint through a blast lane only if it clears the tile before detonation. While fleeing, a greedy fallback picks the longest-surviving adjacent tile if no fully safe path exists.
- **Safe bombing:** a bot only places a bomb if its blast touches a destructible crate or a vulnerable rival **and** a guaranteed safe escape route exists. It skips bombs that would only have a doomed fallback move.
- **Goal BFS:** prioritizes reachable power-ups, then crates, then enemy bombers; aligns to cell centers before bombing and avoids oscillating at cell boundaries.
- **Verified by simulation:** 4-bot matches run to completion without crashes; bots clear crates, collect power-ups, net eliminations, and can win matches.

---

## 🎨 Rendering & Audio

- **`GameCanvas.tsx`:** a single `<canvas>` sized `744×648` logical pixels (`15×13` tiles at `48 px` + 12 px board padding), drawn at up to 2× DPR. Offscreen 2× procedural sprite tiles are cached (2 grass variants, 2 stone variants, steel wall, wooden crate). Snapshots are buffered and rendered **100 ms in the past**, interpolating player and bomb positions between 20 Hz states for smooth 60 FPS motion.
- **Explosion timing:** each new explosion cell fades/scales in over ~450 ms with flickering additive lobes, orange fireball, white-hot core, and embers. Screenshakes are triggered when new explosion IDs arrive and decay exponentially.
- **Events → effects:** server events drive bomb blips, crate wood chips + scorch decals, elimination bursts, pickup sparkles + floating labels, block-fall dust + shake + thud, and victory/defeat fanfares.
- **Audio:** `client/src/audio/sound.ts` lazily creates a single `AudioContext` after the first pointer/key gesture. Mute state persists under `pragmatic-bomberman-muted`. If Web Audio is unavailable, all sound methods become safe no-ops.

---

## 🧪 Tests

```bash
pnpm test
```

The Vitest suite covers:

- Procedural map invariants: border, pillars, 4 L-shaped safe zones, ~65% density
- Spawns, 2 s spawn invulnerability, snapshot fields
- Bomb placement, grid snapping, `maxBombs`, 3.0 s fuse, cross blaze
- Crate stopping rules, double-bomb crate volleys, power-up drop rolls
- Chain reactions in the same tick
- Kill credit, last-survivor wins, simultaneous-elimination draws
- Owner pass-through then solidity; KICK sliding until walls/players
- Continuous movement, corner-assist nudging and turn buffering
- Power-up caps (`maxBombs=6`, `blastRadius=7`, `1.8×` speed, KICK)
- Sudden Death trigger at 0:30, 1.5 s cadence, spiral crushing, timeout draws
- Bot AI: crate bombing, safe escape through an L-pocket, refusal to bomb without a guaranteed escape
- Room manager: quick-join fill behavior, full/duplicate color rules, host migration, 60 s cleanup

---

## ☁️ Deploy to Render (Free Tier)

**Live game (Singapore region):** https://pragmatic-bomberman-sg.onrender.com  
**GitHub repository:** https://github.com/pragmatic-vibe/bomberman  
**Render dashboard:** https://dashboard.render.com/web/srv-dcg1a6vlot8c73d1b3kg

Everything needed is committed in the repo root, including [`render.yaml`](./render.yaml):

```yaml
services:
  - type: web
    name: pragmatic-bomberman
    runtime: node
    plan: free
    buildCommand: pnpm install --frozen-lockfile=false && pnpm build
    startCommand: pnpm start
    healthCheckPath: /health
    envVars:
      - key: NODE_ENV
        value: production
```

### 1. GitHub & redeploying

The code is already pushed to [`pragmatic-vibe/bomberman`](https://github.com/pragmatic-vibe/bomberman) on `main`. The Render web service `pragmatic-bomberman` is connected to that repo (auto-deploy is enabled on the service):

```bash
git add .
git commit -m "your change"
git push
```

If a push does not trigger a Render build automatically (for example, before Render's GitHub webhook is installed on the repository), trigger the deploy manually from the dashboard or with the Render CLI:

```bash
render deploys create srv-dcg1a6vlot8c73d1b3kg --confirm --wait
```

A deploy rebuilds with `pnpm install --frozen-lockfile=false && pnpm build` and restarts with `pnpm start`.

### 2. Deploying fresh from `render.yaml` (Blueprint)

If you ever need to recreate the stack from scratch:

1. Go to **https://dashboard.render.com** → **New +** → **Blueprint**.
2. Connect GitHub and select **pragmatic-vibe/bomberman**.
3. Render detects `render.yaml`. Click **Apply / Deploy**.

The deployed service has:

- **URL:** https://pragmatic-bomberman-sg.onrender.com
- **Health check:** `/health`
- **Plan:** Free · **Region:** Singapore · **Runtime:** Node

- Render runs `pnpm install --frozen-lockfile=false && pnpm build` and starts `pnpm start`.
- Render injects `PORT`; the Node server listens on it and binds `0.0.0.0`.
- Health checks hit `/health` and receive `200 OK` JSON.
- Static files and WebSocket traffic share the same HTTPS/WSS origin — **no CORS, no separate static host, no environment URLs to configure**.
- The client automatically switches to `wss://<your-service>.onrender.com/ws`.

### Render Free Tier notes

- Free services sleep after inactivity. The first load can take **20–50 seconds** while the instance wakes. The client shows:
  > *Connecting / Reconnecting to Game Server (may take 20–30s if waking up from sleep)...*
  and retries with exponential backoff (1 s, 2 s, 4 s, capped at 8 s) with a 15 s connection watchdog. Inputs unlock automatically once `welcome` arrives.
- No persistent disk or database is needed. All rooms are in-memory and empty/abandoned rooms are cleaned up after **60 seconds**, keeping memory well below the 512 MB free-tier limit.
- `pnpm-lock.yaml` is included; `pnpm install --frozen-lockfile=false` ensures clean installs even if the lockfile needs minor resolution. `pnpm-workspace.yaml` explicitly allows esbuild's postinstall binary check under newer pnpm versions.
- The blueprint uses a unique fixed name `pragmatic-bomberman`. If that name is already taken in your Render account, change the `name:` field (or let Render append a suffix) before applying.

### Environment variables

| Key | Value | Required |
| --- | --- | --- |
| `PORT` | Injected automatically by Render; defaults to `3001` locally | No |
| `NODE_ENV` | `production` (set in `render.yaml`) | No |

---

## 🔧 Design Notes & Edge Cases

- **Timeout draws:** With only 20 spiral drops possible in the final 30 seconds (one per 1.5 s), a clever camper can sometimes survive the full clock. If more than one bomber is alive at 0:00, the result is a Draw with reason `timeout`; the overlay explains it. If exactly one is alive, they win as last survivor.
- **Player collision cells:** Elimination and pickup checks use the bomber's rounded grid cell; rendering and movement stay continuous. This keeps blast results predictable while allowing smooth sub-tile motion.
- **Simultaneous flames:** All explosions in a tick are collected before any player is removed, so mutual eliminations correctly resolve to Draw and multi-kill stats are consistent.
- **Corner buffering:** If a turn is requested just outside the 0.35-tile window, the server carries the player along the previous axis until the next lane center enters the window, then turns them there. If the old axis is blocked, the turn falls back immediately to corner-assist steering.
- **Snapshot interpolation:** Bombs that vanish from a snapshot remain visible through the end of their interpolation window so there is no gap before the explosion animation begins.
- **No assets:** Everything visual is drawn from vector/canvas primitives and CSS; everything audible is synthesized in real time.

---

## 📄 License

MIT — use it, fork it, remix it, and blow up your friends responsibly.
