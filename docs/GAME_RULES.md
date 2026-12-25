# Game rules

This document is the design spec the code implements (`shared/src/rules.ts`, `shared/src/engine.ts`).

## Research basis

The official manual/terms of the reference game (*Light Wars AR*, Sunbird Creative Labs) are hosted on a site that was not
reachable from the build environment, so the genre's rules were taken from the publicly available store listing
(Google Play), an independent player guide (lightwarsargame.com) and press coverage (Gadgets Now). What those describe,
and what we took from it as **general genre mechanics** (ideas and rules of play are not protected by copyright):

| Observed in the genre | Glowfront |
| --- | --- |
| Phone = blaster; camera shows the real room | Same idea |
| In-person squads, join nearby or by a **four-letter room code** | 4-letter code, no I/O letters |
| Free For All up to 4 players; Teams up to 6 (3 v 3) | Same limits |
| Players choose a standing spot; play is stationary, turn to aim | Hexagon of 6 spots; spot = identity |
| Hold AIM (left thumb), FIRE (right thumb), reload control | AIM / FIRE / reload |
| Host picks rules; lobby with ready-up | Host settings, ready-up, host starts |
| "Tag Card" shows who tagged you | A *Tag Card* toast shows who hit you |
| Timed round ending with a podium; last/top player wins | Timer or score limit, standings table |
| 18+, private space, flashing-light warning | Same safety stance |
| Solo drones, gunsmith, passes, loot boxes, ads, purchases | **Not implemented** (and none planned) |

Everything concrete – names, numbers, text, art, code – is our own. Numbers such as damage, magazine size and respawn
time are our own tuning.

## Match flow

1. **Lobby** – one player creates a room; others join by code (max 4 in FFA, 6 in Teams). Players pick a spot and a
   blaster, calibrate, and tap *Ready*. The host sets mode, length, score limit and ring radius and starts the match
   once every other player is ready and calibrated. Nobody can join after the match starts.
2. **Countdown** (10 s) – everyone aims at the ring centre; aim is re-centred at *GO*.
3. **Live** – shoot, reload, respawn until the match ends.
4. **Results** – standings, accuracy; host can rematch (back to the lobby) or everyone leaves.

## Modes

* **Free-for-all** (2–4): every other player is an enemy. First to the score limit wins, otherwise most tags when time
  runs out. Ties on tags are broken by fewer eliminations; still level = shared rank.
* **Teams** (2–6): team is decided by spot parity (even spots Cyan, odd spots Magenta – they alternate around the ring).
  Max 3 per team, both teams must have a player. Shots **pass through teammates**. A team's score is the sum of its
  players' tags. First team to the score limit wins; otherwise higher total at time-up; equal = draw.

## Combat

* Health 100. Eliminated at 0.
* Each tag you land scores **1 point**. You lose nothing for being eliminated except time.
* **Respawn** 5 s after elimination with full health and ammo and **2 s spawn protection** (shots against you do nothing).
* **Magazine & reload**: shooting uses 1 round. Reload by tapping ↻ or let the magazine run dry (auto-reload). You cannot
  shoot while reloading. Being eliminated cancels a reload; you respawn with a full magazine.
* **Fire rate** is limited per blaster (cooldown).

| Blaster | Damage | Cooldown | Magazine | Reload | Hits to eliminate |
| --- | --- | --- | --- | --- | --- |
| Pulse | 25 | 350 ms | 12 | 1.6 s | 4 |
| Burst | 10 | 130 ms | 30 | 2.0 s | 10 |
| Rail | 50 | 1100 ms | 4 | 2.4 s | 2 |

## Hit detection

Hitscan on a flat plane. Spot *i* is at angle 60°·*i* on a circle of radius *R* around the arena centre. A shot from
spot *s* with world yaw θ hits the nearest living, connected, non-teammate player whose direction differs from θ by at
most `atan(0.4 m / distance) + assist`, where assist is **5°** when AIM is held and **1°** from the hip. Spawn-protected
players absorb the shot.

## Aim calibration

Two-point: aim at the ring centre (bearing known from your spot), then at the next spot to your right (exactly 60° round
the ring). The app learns the linear map from sensor rotation to world yaw, which absorbs the platform's sign and unit
differences. *Recentre* (or the automatic recentre at GO) re-anchors the centre to cancel gyro drift.

## Solo practice (bots)

The host can add computer opponents in the lobby (or start a room with 1–3 of them from the home screen). Bots occupy
ring spots, are always ready and calibrated, never host, and obey the same health, ammo, reload, respawn, shield and
team rules as people. They pick a random live opponent every 0.65–2.6 s (depending on level), hip-fire with Gaussian
aim error (Easy 28°, Normal 15°, Hard 9°), skip shielded targets, and never shoot teammates. A room with no human left is
deleted immediately.

## Disconnects

A dropped phone can resume its seat with a secret token for up to 30 s (lobby) – during a match it simply stays in the
standings but cannot shoot or be shot until it returns. If a player's side has no connected players left the match ends
as a forfeit. If the host drops, host rights pass to the next connected player.
