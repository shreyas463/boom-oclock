# Boom O'Clock

One shared board. A ten-minute fuse. Then every armed tile detonates at once and the internet watches which country takes the map.

Boom O'Clock is a mobile-first multiplayer game. No account, no paid APIs. You pick a country, spend regenerating charges on tiles, and wait for the clock.

![Landing](docs/landing.png)

![Live board](docs/board.png)

![Detonation](docs/detonation.png)

![Results](docs/results.png)

## How a round works

1. Pick a country. The choice and an anonymous id stay in `localStorage`.
2. During the countdown you hold up to 5 charges and regain 1 every 25 seconds.
3. A charge can land on an empty tile or a tile your country already owns. The tile's charge goes up by one. Nothing explodes yet. A tile at or above critical mass sits armed, glowing.
4. At zero the server resolves the board. Clients replay the same waves.
5. The country with the most tiles wins. A fresh board starts after the results.

Each round starts empty. A persistent board would reward whoever arrived first and leave late players staring at a finished map. The countdown is the event; the reset is what makes the next ten minutes matter. Round history and the all-time country table keep the long game.

Private boards use the same rules with a 2, 5, or 10 minute fuse and an invite link.

If fewer than 3 people are on a board, clearly labeled bot teams keep placing so the map does not look abandoned.

## Chain reaction

The board is 48×48. Critical mass equals the number of neighbors: 2 in a corner, 3 on an edge, 4 in the middle.

When the fuse ends, resolution is deterministic and simultaneous:

1. Every armed tile blasts in the same wave.
2. A blast spends critical-mass charge, keeps any remainder, and sends one orb to each neighbor.
3. Those neighbors take the blasting team's color and gain that charge.
4. If several teams hit one tile in the same wave, the team that sent the most orbs takes it. A tie keeps the current owner when that owner is tied; otherwise the lexicographically smallest team id wins.
5. Repeat until no tile is armed.

The same function runs on the server and in the browser, so every client plays the same waves.

## Architecture

```mermaid
flowchart LR
  Phone[Phone or desktop] -->|HTTP join and place| API[Next.js routes]
  Phone -->|WebSocket, SSE, or poll| API
  API --> Game[In-memory authoritative board]
  Game --> Rules[Chain reaction resolver]
  Game --> DB[(Postgres or local PGlite)]
  Rules --> Replay[Round replay and share card]
```

The server owns charges, regen, placement legality, and the clock. Realtime updates go out over WebSocket when the custom server is running, with Server-Sent Events and one-second polling as fallbacks. Board snapshots are compact team-index and charge pairs.

Storage is Postgres when `DATABASE_URL` is set. Local development uses PGlite.

## Stack

- Next.js and React
- Node custom server with `ws`
- Postgres / PGlite
- Vitest for the resolver
- Playwright for multiplayer rounds

## Run locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000`.

Short rounds for testing:

```bash
BOOM_ROUND_MS=20000 npm run dev
```

```bash
npm test
npm run build
npm start
npx playwright test
```

## Live

The published app is proposed from this project. After it is confirmed, the live URL is the one on the publish card.

Set `BOOM_ROUND_MS` only for local testing. The public board uses a 10-minute fuse.
