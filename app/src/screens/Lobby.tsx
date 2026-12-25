import React, { useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ArenaMap } from '../components/ArenaMap';
import { Button, Card, Chip, H, P } from '../components/ui';
import { aim, useGame } from '../game';
import { Screen } from './Menu';
import { colors, teamColor, teamName } from '../theme';
import {
  ARENA_RADIUS_OPTIONS,
  DURATION_OPTIONS,
  SCORE_LIMIT_OPTIONS,
  WEAPONS,
  WEAPON_IDS,
  BOT_LEVELS,
  BOT_LEVEL_IDS,
  maxPlayersFor,
  type BotLevel,
} from '../../../shared/src/index';

export function Lobby(props: { onCalibrate: () => void }) {
  const { state, me, isHost, client, error } = useGame();
  const { width } = useWindowDimensions();
  const [botLevel, setBotLevel] = useState<BotLevel>('normal');
  if (!state || !me) return null;
  const s = state.settings;
  const connected = state.players.filter((p) => p.connected);
  const everyoneReady = connected.every((p) => p.id === state.hostId || p.ready);
  const botCount = state.players.filter((p) => p.bot).length;
  const full = state.players.length >= maxPlayersFor(s.mode);
  const canStart = isHost && connected.length >= 2 && everyoneReady && me.calibrated;
  const calibrated = me.calibrated && aim.calibrated;

  return (
    <Screen>
      <View style={styles.codeRow}>
        <View>
          <Text style={styles.small}>ROOM CODE</Text>
          <Text style={styles.code}>{state.code}</Text>
        </View>
        <Button label="Leave" kind="ghost" onPress={() => client.leave()} />
      </View>
      <P dim>
        {botCount > 0 && state.players.length === botCount + 1
          ? 'Solo practice: the computer players are ready — calibrate, then start.'
          : 'Share this code. Friends tap “Join room” and enter it.'}
      </P>

      <Card style={{ marginTop: 12 }}>
        <H>
          Players ({state.players.length}/{maxPlayersFor(s.mode)})
        </H>
        {state.players.map((p) => (
          <View key={p.id} style={styles.playerRow}>
            <View style={[styles.dot, { backgroundColor: p.team ? teamColor(p.team) : colors.lime, opacity: p.connected ? 1 : 0.3 }]} />
            <Text style={styles.playerName}>
              {p.name}
              {p.id === state.hostId ? '  ★' : ''}
              {p.id === me.id ? '  (you)' : ''}
            </Text>
            {isHost && p.bot && <Chip label="Remove" onPress={() => client.send({ t: 'removeBot', id: p.id })} />}
            <Text style={styles.small}>
              {p.bot ? 'BOT' : !p.connected ? 'offline' : p.id === state.hostId ? (p.calibrated ? 'host · calibrated' : 'host') : p.ready ? 'READY' : p.calibrated ? 'calibrated' : '…'}
            </Text>
          </View>
        ))}
        {isHost && (
          <View style={{ marginTop: 8 }}>
            <Text style={styles.small}>COMPUTER OPPONENTS</Text>
            <View style={styles.wrap}>
              {BOT_LEVEL_IDS.map((l) => (
                <Chip key={l} label={BOT_LEVELS[l].name} selected={botLevel === l} onPress={() => setBotLevel(l)} />
              ))}
            </View>
            <View style={{ height: 8 }} />
            <Button label="＋ Add bot" kind="ghost" disabled={full} onPress={() => client.send({ t: 'addBot', level: botLevel })} />
          </View>
        )}
      </Card>

      <Card>
        <H>Pick your spot</H>
        <P dim>
          Stand on the matching place in your room. {s.mode === 'teams' ? 'Your spot decides your team.' : ''}
        </P>
        <View style={{ alignItems: 'center', marginVertical: 8 }}>
          <ArenaMap
            size={Math.min(width - 72, 300)}
            players={state.players}
            mode={s.mode}
            meId={me.id}
            onPick={(spot) => client.send({ t: 'setSpot', spot })}
          />
        </View>
        {me.team && (
          <Text style={{ color: teamColor(me.team), fontWeight: '800', textAlign: 'center' }}>
            You are on Team {teamName(me.team)}
          </Text>
        )}
      </Card>

      <Card>
        <H>Your blaster</H>
        <View style={styles.wrap}>
          {WEAPON_IDS.map((id) => (
            <Chip key={id} label={WEAPONS[id].name} selected={me.weapon === id} onPress={() => client.send({ t: 'setWeapon', weapon: id })} />
          ))}
        </View>
        <P dim>{WEAPONS[me.weapon].blurb}</P>
      </Card>

      <Card>
        <H>Match rules {isHost ? '' : '(host decides)'}</H>
        <Text style={styles.small}>MODE</Text>
        <View style={styles.wrap}>
          <Chip label="Free-for-all" selected={s.mode === 'ffa'} disabled={!isHost} onPress={() => client.send({ t: 'setSettings', settings: { mode: 'ffa' } })} />
          <Chip label="Teams" selected={s.mode === 'teams'} disabled={!isHost} onPress={() => client.send({ t: 'setSettings', settings: { mode: 'teams' } })} />
        </View>
        <Text style={styles.small}>LENGTH</Text>
        <View style={styles.wrap}>
          {DURATION_OPTIONS.map((d) => (
            <Chip key={d} label={`${d / 60} min`} selected={s.durationSec === d} disabled={!isHost} onPress={() => client.send({ t: 'setSettings', settings: { durationSec: d } })} />
          ))}
        </View>
        <Text style={styles.small}>{s.mode === 'teams' ? 'TEAM SCORE TO WIN' : 'SCORE TO WIN'}</Text>
        <View style={styles.wrap}>
          {SCORE_LIMIT_OPTIONS.map((d) => (
            <Chip key={d} label={`${d}`} selected={s.scoreLimit === d} disabled={!isHost} onPress={() => client.send({ t: 'setSettings', settings: { scoreLimit: d } })} />
          ))}
        </View>
        <Text style={styles.small}>RING RADIUS (CENTRE TO PLAYER)</Text>
        <View style={styles.wrap}>
          {ARENA_RADIUS_OPTIONS.map((d) => (
            <Chip key={d} label={`${d} m`} selected={s.arenaRadiusM === d} disabled={!isHost} onPress={() => client.send({ t: 'setSettings', settings: { arenaRadiusM: d } })} />
          ))}
        </View>
      </Card>

      <Card>
        <H>Get ready</H>
        <Button
          label={calibrated ? '✓ Calibrated — redo' : 'Calibrate aim'}
          kind={calibrated ? 'ghost' : 'primary'}
          disabled={me.spot === null}
          onPress={props.onCalibrate}
        />
        <View style={{ height: 10 }} />
        {!isHost && (
          <Button
            label={me.ready ? 'Ready ✓ (tap to cancel)' : 'I’m ready'}
            kind={me.ready ? 'ghost' : 'primary'}
            disabled={!calibrated}
            onPress={() => client.send({ t: 'ready', value: !me.ready })}
          />
        )}
        {isHost && (
          <Button label="Start match" disabled={!canStart || !calibrated} onPress={() => client.send({ t: 'start' })} />
        )}
        {isHost && !everyoneReady && <P dim>Waiting for players to get ready…</P>}
        {isHost && connected.length < 2 && <P dim>Need at least 2 players.</P>}
        {!!error && <Text style={styles.error}>{error}</Text>}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  codeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  code: { color: colors.cyan, fontSize: 48, fontWeight: '900', letterSpacing: 10 },
  small: { color: colors.dim, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginTop: 6, marginBottom: 4 },
  playerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: 10 },
  playerName: { color: colors.text, fontSize: 16, fontWeight: '700', flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  error: { color: colors.red, marginTop: 8, fontWeight: '700' },
});
