# Privacy

Glowfront is designed to collect as little as possible.

**What the app stores on your phone:** your nickname, preferred server address, haptics / flashing-effects settings and
whether you accepted the safety notice (local storage only).

**What the game server receives while you are in a room:** your nickname, a random player ID and secret session token,
the room code, and in-match actions (spot, blaster choice, ready state, aim direction at the moment you fire, reload).
This is held in memory only, shown to the other players in your room, and deleted when the room closes (an empty room
closes within about a minute). Server logs contain no personal data by default.

**Camera:** used live as a background. Frames are never recorded, stored or transmitted.
**Motion sensors:** used on the device to work out where you are aiming. Readings never leave your phone; only the
resulting aim direction when you fire is sent.
**Not collected:** location, contacts, advertising IDs, microphone, analytics, crash-reporting data.

**Third parties:** none by default. If you host the server behind a service (for the default deployment, Google Cloud Run), that service may
log IP addresses under its own policy.

**Children:** the game is intended for people aged 18 and over.

**Contact / deletion:** there is nothing to delete server-side after a room closes; to remove local data, clear the
app's storage or uninstall it. If you operate your own server, you are the data controller for it.
