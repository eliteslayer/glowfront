# Glowfront

An original, open-source **real-time multiplayer AR laser-tag party game** for **Android and iOS**.
Your phone is the blaster, the camera shows your real room, and your friends show up as glowing markers you turn and
shoot at. Free-for-all (2–4 players) and Teams (up to 3 v 3), joined with a four-letter room code.

> **Independent project.** Glowfront is inspired by the general genre of face-to-face phone laser tag (the game
> "Light Wars AR" was studied as a reference for what the genre feels like). It is **not affiliated with or endorsed by**
> that game or its developer, and contains none of their code, artwork, names, text or assets.
> See [LEGAL.md](LEGAL.md).

## How it works

```
 phone (Expo / React Native)  ──WebSocket──▶  game server (Node + ws)
   camera + motion sensors                      authoritative Room engine
   AR markers + HUD                             hit detection, health, scoring
          ▲                                               │
          └──────────── shared/ (rules, protocol, engine, aim maths) ◀─┘
```

* **`shared/`** – pure TypeScript: rules and tuning, wire protocol + validation, the authoritative `Room` engine and the
  aim-calibration maths. 31 unit tests.
* **`server/`** – a small WebSocket server (rooms, reconnect/resume, rate limiting, health check). 6 integration tests
  plus a real-time bot match (`npm run e2e`).
* **`app/`** – the Expo app for both platforms: menus, lobby, calibration, AR game screen, results.

### How aiming works (no GPS, no markers)

Everyone stands on a **spot** on a regular hexagon in the same room (radius chosen by the host, 1.5–4 m). The lobby map
tells you which spot is yours, so the server knows where everyone *physically* is. Each phone tracks how far it has
turned about the vertical axis (gyroscope projected onto gravity, so it works however you hold the phone). A quick
**two-point calibration** – aim at the ring centre, then at the next spot to your right – teaches the app the sensor's
sign/scale and anchors it to the room. When you fire, the phone sends its world-space aim direction; the **server** does
the hitscan against the other players' known spots, applies cooldown/ammo/damage, and broadcasts the result. The camera
view gets AR markers at the bearing of each player.

Hip-fire has a tiny lock-on window; holding **AIM** widens it, so aiming down sights matters.

## Game rules

See [docs/GAME_RULES.md](docs/GAME_RULES.md) for the full rules, blaster stats and how they were derived.

## Quick start

Prerequisites: Node 22+, and the Expo Go app (or a dev build) on your phones.

```bash
npm run install:all     # shared + server + app dependencies
npm test                # 37 tests
npm run server          # game server on :8080
```

In a second terminal, point the app at your computer's LAN address and start Expo:

```bash
cp .env.example app/.env        # for local play set EXPO_PUBLIC_SERVER_URL=ws://192.168.1.50:8080
npm run app
```

Scan the QR code with Expo Go (Android) or the Camera app (iOS). You can also change the server address in the app under
**Settings**. For play over the internet, host the server behind TLS and use a `wss://` address.

### Smoke test without phones

```bash
cd server && npm run e2e         # two bots play a real match against a real server (~15 s)
```

### Deploying the server

**Google Cloud Run (default hosting).** The app's default server is the Cloud Run service
`wss://glowfront-server-535180937153.us-east1.run.app`. To deploy your own copy:

```bash
gcloud config set project YOUR_PROJECT_ID
scripts/deploy-cloudrun.sh glowfront-server us-east1     # service name, region
```

The script stages `server/` + `shared/` with production dependencies only and uploads them (no server-side build, so it also
works on the no-billing Google Cloud Starter Tier). Notes:

- It deploys with `--max=1`: rooms live in server memory, so every player must reach the same instance. Never raise this
  without moving room state to a shared store.
- Cloud Run caps a single WebSocket connection at the request timeout (up to 60 min). The client automatically reconnects
  and resumes its seat using its session token, so a match survives the reconnect.
- Point the app at your service by setting `EXPO_PUBLIC_SERVER_URL=wss://<your-service-host>` (or in-app **Settings**).

**Anywhere else.** Any host that runs a Docker container or Node 22 and supports WebSockets works (Render, Fly.io, Railway,
a VPS…):

```bash
docker build -t glowfront-server .
docker run -p 8080:8080 glowfront-server    # put a TLS-terminating proxy in front for wss://
```

`GET /healthz` returns `{ ok: true, rooms: n }`. State is in memory; a single instance is enough for a party game.

### Building installable apps

```bash
cd app
npx eas-cli@latest build --profile preview --platform android   # installable APK
npx eas-cli@latest build --profile preview --platform ios       # needs an Apple developer account
```

## Status & honest caveats

* The engine, protocol, server and the whole app **type-check, bundle for Android and iOS, and the logic is covered by
  automated tests**. The sensor/camera experience could not be exercised on physical phones in the environment this was
  built in, so **expect to tune on real devices**: camera field of view (`HFOV` in `app/src/screens/Game.tsx`),
  hit-window sizes (`shared/src/rules.ts`) and aim drift. The calibration is designed to be platform-agnostic, but please
  report any device where the aim direction feels mirrored or scaled.
* Cheating: the server trusts each phone's reported aim direction (it is a friends-in-a-room party game). Everything
  else – ammo, cooldown, damage, scoring, respawn, timing – is server-authoritative.
* Solo practice vs 1–3 server-side bots (Easy / Normal / Hard) is included. Not included yet: drone modes, sound effects, unlockables/cosmetics (intentionally – no purchases or ads).
* Aim only tracks left/right turning; shots are resolved on a flat plane at chest height.

## Safety

18+, private indoor space or enclosed yard with permission, stay on your spot, flashing-light warning and a **Reduce
flashing effects** setting. The first-launch screen requires acknowledging this.

## License

MIT – see [LICENSE](LICENSE).
