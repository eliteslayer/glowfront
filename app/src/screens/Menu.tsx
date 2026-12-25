import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Chip, H, P } from '../components/ui';
import { client, useGame } from '../game';
import { DEFAULT_SERVER_URL, useSettings } from '../settings';
import { colors } from '../theme';
import {
  BOT_LEVELS,
  BOT_LEVEL_IDS,
  MAX_SOLO_BOTS,
  normaliseCode,
  normaliseName,
  WEAPONS,
  WEAPON_IDS,
  type BotLevel,
} from '../../../shared/src/index';

export type MenuRoute = 'home' | 'howto' | 'settings' | 'about';

export function Screen(props: { children: React.ReactNode; title?: string; onBack?: () => void }) {
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {props.onBack && (
          <Button label="‹ Back" kind="ghost" onPress={props.onBack} style={{ alignSelf: 'flex-start', marginBottom: 12 }} />
        )}
        {props.title && <Text style={styles.title}>{props.title}</Text>}
        {props.children}
      </ScrollView>
    </SafeAreaView>
  );
}

/** First-launch age + safety acknowledgement. */
export function LegalGate() {
  const { update } = useSettings();
  return (
    <Screen title="Before you play">
      <Card>
        <H>Safety</H>
        <P>
          Glowfront is played face to face. Your phone is a pretend laser-tag blaster: nothing physical is fired and
          nobody is ever aimed at for real.
        </P>
        <View style={{ height: 8 }} />
        <P>• Play only in a private, well-lit space (or a private yard) with the owner’s permission.</P>
        <P>• Stand on your spot and turn on the spot. Do not run, walk or jump while looking at the screen.</P>
        <P>• Clear the area of furniture, steps, glass, water and pets before you start.</P>
        <P>• Only point your phone at friends who have agreed to play. Never play in public places.</P>
        <P>• Pause and stop if anyone feels unwell or a bystander walks in.</P>
      </Card>
      <Card>
        <H>Flashing lights</H>
        <P>
          The game uses flashes and bright colours. A small number of people can have seizures triggered by flashing
          lights. If you have epilepsy or have felt unwell around flashing lights, talk to a doctor first, and turn on
          “Reduce flashing effects” in Settings.
        </P>
      </Card>
      <Card>
        <H>Camera & privacy</H>
        <P>
          The camera is used live as a backdrop only. Video is never recorded, saved or sent anywhere. Your nickname,
          room code and in-match actions go to the game server to run the match.
        </P>
      </Card>
      <Button label="I am 18 or older and agree" onPress={() => update({ ageConfirmed: true })} />
      <P dim>
        Glowfront is an independent, original game and is not affiliated with or endorsed by the makers of any other
        laser-tag app.
      </P>
    </Screen>
  );
}

export function Home(props: { go: (r: MenuRoute) => void }) {
  const { settings, update } = useSettings();
  const { status, error } = useGame();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [soloBots, setSoloBots] = useState(2);
  const [soloLevel, setSoloLevel] = useState<BotLevel>('normal');
  const [localError, setLocalError] = useState<string | null>(null);

  const name = normaliseName(settings.name);
  const run = async (fn: () => Promise<void>) => {
    setLocalError(null);
    if (!name) return setLocalError('Enter a nickname first.');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setLocalError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cleanCode = normaliseCode(code);

  return (
    <Screen>
      <Text style={styles.logo}>GLOWFRONT</Text>
      <Text style={styles.tag}>Face-to-face AR laser tag for your phone</Text>

      <Card>
        <H>Your nickname</H>
        <TextInput
          value={settings.name}
          onChangeText={(t) => update({ name: t })}
          placeholder="e.g. Nova"
          placeholderTextColor={colors.dim}
          maxLength={16}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </Card>

      <Card>
        <H>Solo practice</H>
        <P dim>No friends nearby? Play against computer opponents. They appear as markers around an imaginary ring.</P>
        <Text style={styles.small}>OPPONENTS</Text>
        <View style={styles.row}>
          {Array.from({ length: MAX_SOLO_BOTS }, (_, i) => i + 1).map((n) => (
            <Chip key={n} label={`${n}`} selected={soloBots === n} onPress={() => setSoloBots(n)} />
          ))}
        </View>
        <Text style={styles.small}>DIFFICULTY</Text>
        <View style={styles.row}>
          {BOT_LEVEL_IDS.map((l) => (
            <Chip key={l} label={BOT_LEVELS[l].name} selected={soloLevel === l} onPress={() => setSoloLevel(l)} />
          ))}
        </View>
        <View style={{ height: 10 }} />
        <Button
          label="Start solo practice"
          disabled={busy}
          onPress={() => run(() => client.create(settings.serverUrl, name!, { bots: soloBots, level: soloLevel }))}
        />
      </Card>

      <Card>
        <H>Host a match</H>
        <Button label="Create room" disabled={busy} onPress={() => run(() => client.create(settings.serverUrl, name!))} />
        <P dim>You choose Free-for-all (2–4) or Teams (up to 3 v 3) in the lobby.</P>
      </Card>

      <Card>
        <H>Join a match</H>
        <TextInput
          value={code}
          onChangeText={(t) => setCode(t.toUpperCase())}
          placeholder="ROOM CODE"
          placeholderTextColor={colors.dim}
          maxLength={4}
          autoCapitalize="characters"
          autoCorrect={false}
          style={[styles.input, { letterSpacing: 8, textAlign: 'center', fontSize: 22 }]}
        />
        <View style={{ height: 10 }} />
        <Button
          label="Join room"
          kind="ghost"
          disabled={busy || !cleanCode}
          onPress={() => run(() => client.join(settings.serverUrl, cleanCode!, name!))}
        />
      </Card>

      {(busy || status === 'connecting') && <ActivityIndicator color={colors.cyan} />}
      {(localError || error) && <Text style={styles.error}>{localError ?? error}</Text>}

      <View style={styles.row}>
        <Chip label="How to play" onPress={() => props.go('howto')} />
        <Chip label="Settings" onPress={() => props.go('settings')} />
        <Chip label="About & legal" onPress={() => props.go('about')} />
      </View>
    </Screen>
  );
}

export function HowToPlay(props: { back: () => void }) {
  return (
    <Screen title="How to play" onBack={props.back}>
      <Card>
        <H>The idea</H>
        <P>
          Everyone stands on their own spot in a ring in the same room. The camera shows your real surroundings; the
          game draws glowing markers over your friends. Turn on the spot to aim, tap FIRE to shoot.
        </P>
      </Card>
      <Card>
        <H>Setting up</H>
        <P>1. One person creates a room; the others join with the 4-letter code.</P>
        <P>2. Everyone picks a spot on the map and stands on the matching place in the real room.</P>
        <P>3. Mark the centre of the ring (a cushion works). Each player calibrates: aim at the centre, then turn to aim at the next spot on your right.</P>
        <P>4. Tap Ready. The host starts; a 10 second countdown follows. Point at the centre when it ends — the game re-centres your aim.</P>
      </Card>
      <Card>
        <H>Playing alone</H>
        <P>Tap “Start solo practice” on the home screen and pick 1–3 computer opponents and a difficulty. Pretend a ring of players surrounds you: pick your spot, calibrate (centre, then the next spot 60° to your right) and turn on the spot to find the glowing markers. Bots hip-fire with limited accuracy, and respect the same health, ammo, respawn and shield rules as people.</P>
      </Card>
      <Card>
        <H>Rules</H>
        <P>• Everyone starts with 100 health and a full magazine.</P>
        <P>• Hit enemies to damage them. At 0 health you are eliminated, the shooter scores 1 point, and you respawn after 5 seconds with 2 seconds of protection.</P>
        <P>• Hold AIM to aim down sights — it widens your lock-on window. Hip-fire is much harder.</P>
        <P>• Reload when low. You cannot shoot while reloading. Empty magazines reload automatically.</P>
        <P>• Free-for-all: first to the score limit or the highest score at the end wins.</P>
        <P>• Teams: shots pass through teammates. Team scores add up; higher team score wins.</P>
        <P>• When you are tagged, a Tag Card shows who hit you.</P>
      </Card>
      <Card>
        <H>Blasters</H>
        {WEAPON_IDS.map((id) => (
          <P key={id}>
            <Text style={{ fontWeight: '800' }}>{WEAPONS[id].name}</Text> — {WEAPONS[id].blurb} ({WEAPONS[id].damage} dmg,{' '}
            {WEAPONS[id].magazine} rounds)
          </P>
        ))}
      </Card>
      <Card>
        <H>Aim drifting?</H>
        <P>
          Phone sensors drift slowly. Tap RECENTRE while pointing at the middle of the ring, or calibrate again between
          matches.
        </P>
      </Card>
    </Screen>
  );
}

export function SettingsScreen(props: { back: () => void }) {
  const { settings, update } = useSettings();
  const [url, setUrl] = useState(settings.serverUrl);
  return (
    <Screen title="Settings" onBack={props.back}>
      <Card>
        <H>Game server</H>
        <P dim>Use wss:// for internet play. Everyone in a match must use the same server.</P>
        <TextInput
          value={url}
          onChangeText={setUrl}
          onEndEditing={() => update({ serverUrl: url.trim() || DEFAULT_SERVER_URL })}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
          placeholder={DEFAULT_SERVER_URL}
          placeholderTextColor={colors.dim}
        />
      </Card>
      <Card>
        <Toggle label="Haptic feedback" value={settings.haptics} onChange={(v) => update({ haptics: v })} />
        <Toggle
          label="Reduce flashing effects"
          value={settings.reduceFlashes}
          onChange={(v) => update({ reduceFlashes: v })}
        />
      </Card>
    </Screen>
  );
}

function Toggle(props: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[styles.row, { justifyContent: 'space-between', paddingVertical: 6 }]}>
      <Text style={{ color: colors.text, fontSize: 16 }}>{props.label}</Text>
      <Switch value={props.value} onValueChange={props.onChange} />
    </View>
  );
}

export function About(props: { back: () => void }) {
  return (
    <Screen title="About & legal" onBack={props.back}>
      <Card>
        <H>Independent game</H>
        <P>
          Glowfront is an original, open-source (MIT) project. It is inspired by the general idea of phone-based,
          face-to-face laser tag, but all names, artwork, rules text, code and tuning are our own. It is not affiliated
          with, sponsored by or endorsed by the makers of any other laser-tag game or app. All trademarks belong to
          their respective owners.
        </P>
      </Card>
      <Card>
        <H>Privacy</H>
        <P>
          No accounts. We do not record camera video. The server only sees your nickname, a random player ID and your
          in-match actions, and forgets them when a room closes. See PRIVACY.md in the repository.
        </P>
      </Card>
      <Card>
        <H>Age rating</H>
        <P>Intended for players 18 and over. Stylised, non-realistic, bloodless tag play with no purchases or ads.</P>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 18, paddingBottom: 40 },
  title: { color: colors.text, fontSize: 26, fontWeight: '900', marginBottom: 14 },
  logo: { color: colors.cyan, fontSize: 40, fontWeight: '900', letterSpacing: 4, marginTop: 8 },
  tag: { color: colors.dim, marginBottom: 18 },
  input: {
    backgroundColor: colors.panelAlt,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    color: colors.text,
    padding: 12,
    fontSize: 16,
  },
  error: { color: colors.red, marginVertical: 8, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  small: { color: colors.dim, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginTop: 8, marginBottom: 4 },
});
