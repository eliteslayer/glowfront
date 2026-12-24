# Legal & compliance notes

*This is a good-faith engineering summary, not legal advice. If you plan to publish commercially, have a lawyer review it.*

## Relationship to other games

Glowfront is an **independent, original work**. It was inspired by the general concept of phone-based, face-to-face
"AR laser tag" games, and the public description of one such game (Light Wars AR) was read to understand the genre's
rules of play.

* **Ideas, game rules and mechanics are not protected by copyright** (e.g. 17 U.S.C. §102(b); EU *SAS Institute v WPL*,
  *Nintendo v PC Box* line of reasoning). Things like "tag opponents with your phone, health bar, respawn, free-for-all
  and team modes, four-letter room codes" are general and widely used across the genre.
* **We did not copy protected expression**: no code, no decompiled or scraped data, no artwork, icons, sounds, UI
  layouts, screenshots, text, level/weapon names, or store listing content. The icon was created for this project; all UI
  strings are written fresh; blaster names (Pulse / Burst / Rail) and all numbers are our own.
* **Name & trade dress**: the game is called *Glowfront*, with its own logo and colour scheme. It does not use "Light
  Wars" or similar branding. The only mentions of the other title are factual, nominative references in documentation.
* No affiliation, sponsorship or endorsement is claimed. All trademarks belong to their owners.
* The reference game's own terms/manual page could not be fetched while building this; the independent player guide and
  public store listing were used instead (see [docs/GAME_RULES.md](docs/GAME_RULES.md)). Nothing here depends on
  circumventing any access restriction.

## Licences

* Project code: MIT (see `LICENSE`).
* Dependencies are used under their own permissive licences (Expo, React Native, `ws`, `tsx`, `vitest`, TypeScript – MIT/Apache-2.0).
* Icon artwork: generated for this project; treat as part of the repo under MIT.

## Player safety (also shown in-app at first launch)

* Adults only (18+) – the genre is played with realistic-feeling "blaster" behaviour and we follow the conservative stance.
* Play in a private, clear, well-lit space with the owner's permission; stay on your spot; never in public.
* Only aim at consenting participants. Nothing physical is fired.
* Photosensitivity warning and a **Reduce flashing effects** setting.

## Privacy & platform compliance

* No accounts, no analytics, no ads, no in-app purchases, no tracking SDKs. See [PRIVACY.md](PRIVACY.md).
* Camera permission is used only to display a live preview; frames are never stored or transmitted.
  iOS usage strings are provided for camera and motion access. Android requests only `CAMERA`
  (microphone permission is explicitly blocked).
* No location permission is requested; rooms are joined by code.
* iOS: `ITSAppUsesNonExemptEncryption=false` (only standard TLS). Local-network cleartext (`ws://`) is allowed for
  development only – production builds should use `wss://`.
* Before publishing to the stores you will need your own developer accounts, a privacy-policy URL (host PRIVACY.md),
  and to fill in the store data-safety / privacy-nutrition forms (answers: nickname + gameplay actions, processed
  ephemerally, not linked to identity, not shared).
