import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { CameraBackdrop } from '../components/CameraBackdrop';
import { Button } from '../components/ui';
import { aim, useGame } from '../game';
import { useSettings } from '../settings';
import { colors, SPOT_COLORS, teamColor, teamName } from '../theme';
import { fmtClock, useOrientationLock } from '../util';
import {
  WEAPONS,
  bearing,
  spotPosition,
  wrapAngle,
  type GameEvent,
  type PlayerView,
} from '../../../shared/src/index';

/** Approximate horizontal field of view of a phone's back camera in landscape. */
const HFOV = (62 * Math.PI) / 180;

interface Toast {
  id: number;
  text: string;
  color: string;
}

export function Game() {
  useOrientationLock(true);
  useKeepAwake();
  const { state, me, client } = useGame();
  const { settings } = useSettings();
  const { width, height } = useWindowDimensions();

  const [now, setNow] = useState(() => client.serverNow());
  const [yaw, setYaw] = useState(0);
  const [aimed, setAimed] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [tag, setTag] = useState<{ by: string; at: number } | null>(null);
  const aimedRef = useRef(false);
  const flash = useRef(new Animated.Value(0)).current;
  const hitMarker = useRef(new Animated.Value(0)).current;
  const toastId = useRef(0);
  const fireTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    aim.start();
    const t = setInterval(() => {
      setNow(client.serverNow());
      setYaw(aim.yaw());
    }, 33);
    return () => {
      clearInterval(t);
      if (fireTimer.current) clearInterval(fireTimer.current);
    };
  }, [client]);

  useEffect(() => {
    const nameOf = (id: string) => stateRef.current?.players.find((p) => p.id === id)?.name ?? '?';
    const colorOf = (id: string) => {
      const p = stateRef.current?.players.find((x) => x.id === id);
      return p?.team ? teamColor(p.team) : SPOT_COLORS[p?.spot ?? 0]!;
    };
    const toast = (text: string, color: string) => {
      const id = ++toastId.current;
      setToasts((t) => [...t.slice(-3), { id, text, color }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
    };
    const buzz = (fn: () => Promise<void>) => {
      if (settings.haptics) fn().catch(() => {});
    };
    return client.onEvent((e: GameEvent) => {
      const myId = client.getSnapshot().playerId;
      switch (e.type) {
        case 'start':
          aim.recentre(); // players are told to point at the centre during the countdown
          break;
        case 'hit':
          if (e.targetId === myId) {
            setTag({ by: nameOf(e.shooterId), at: Date.now() });
            flash.setValue(settings.reduceFlashes ? 0.12 : 0.35);
            Animated.timing(flash, { toValue: 0, duration: 500, useNativeDriver: true }).start();
            buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
          } else if (e.shooterId === myId) {
            hitMarker.setValue(1);
            Animated.timing(hitMarker, { toValue: 0, duration: 250, useNativeDriver: true }).start();
            buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
          }
          break;
        case 'kill':
          toast(`${nameOf(e.shooterId)} tagged out ${nameOf(e.targetId)}`, colorOf(e.shooterId));
          if (e.shooterId === myId) buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
          break;
        case 'shot':
          if (e.shooterId === myId) buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
          break;
        case 'respawn':
          if (e.playerId === myId) toast('Back in the fight!', colors.lime);
          break;
      }
    });
  }, [client, flash, hitMarker, settings.haptics, settings.reduceFlashes]);

  const mySpot = me?.spot ?? 0;
  const radius = state?.settings.arenaRadiusM ?? 2.5;
  const myPos = useMemo(() => spotPosition(mySpot, radius), [mySpot, radius]);

  if (!state || !me) return null;
  const live = state.phase === 'live';
  const countdown = state.phase === 'countdown';
  const weapon = WEAPONS[me.weapon];
  const canAct = live && me.alive;

  const sendFire = () => {
    if (!canAct) return;
    client.send({ t: 'fire', yaw: aim.yaw(), aimed: aimedRef.current });
  };
  const startFiring = () => {
    sendFire();
    if (fireTimer.current) clearInterval(fireTimer.current);
    fireTimer.current = setInterval(sendFire, 90);
  };
  const stopFiring = () => {
    if (fireTimer.current) clearInterval(fireTimer.current);
    fireTimer.current = null;
  };
  const setAim = (v: boolean) => {
    aimedRef.current = v;
    setAimed(v);
  };

  const others = state.players.filter((p) => p.id !== me.id && p.connected && p.spot !== null);

  const scoreLine =
    state.teamScores !== null
      ? { a: state.teamScores.A, b: state.teamScores.B }
      : null;
  const leaderKills = Math.max(...state.players.map((p) => p.kills));
  const respawnIn = me.respawnAt ? Math.max(0, me.respawnAt - now) : 0;
  const protectedNow = me.protectedUntil > now;

  return (
    <View style={styles.root}>
      <CameraBackdrop />

      {/* AR markers */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {others.map((p) => (
          <Marker
            key={p.id}
            p={p}
            me={me}
            myPos={myPos}
            radius={radius}
            yaw={yaw}
            width={width}
            height={height}
            now={now}
          />
        ))}
      </View>

      {/* Crosshair */}
      <View style={styles.crossWrap} pointerEvents="none">
        <View
          style={[
            styles.reticle,
            aimed ? { width: 70, height: 70, borderRadius: 35, borderColor: colors.lime } : { width: 26, height: 26, borderRadius: 13 },
            !me.alive && { opacity: 0.2 },
          ]}
        />
        <Animated.View style={[styles.hitX, { opacity: hitMarker }]}>
          <Text style={{ color: colors.red, fontSize: 36, fontWeight: '900' }}>✕</Text>
        </Animated.View>
      </View>

      {/* Damage flash */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.red, opacity: flash }]} />
      {protectedNow && me.alive && <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shield]} />}

      {/* Top HUD */}
      <View style={styles.top} pointerEvents="none">
        <View style={styles.hudBox}>
          <Text style={styles.hudLabel}>HEALTH</Text>
          <View style={styles.healthTrack}>
            <View style={[styles.healthFill, { width: `${me.health}%`, backgroundColor: me.health > 40 ? colors.lime : colors.red }]} />
          </View>
          <Text style={styles.hudNum}>{me.health}</Text>
        </View>
        <View style={[styles.hudBox, { alignItems: 'center' }]}>
          <Text style={styles.timer}>{live ? fmtClock(state.endsAt - now) : '—:——'}</Text>
          {scoreLine ? (
            <Text style={styles.score}>
              <Text style={{ color: teamColor('A') }}>{scoreLine.a}</Text>
              <Text style={{ color: colors.dim }}>  :  </Text>
              <Text style={{ color: teamColor('B') }}>{scoreLine.b}</Text>
              <Text style={{ color: colors.dim }}>  / {state.settings.scoreLimit}</Text>
            </Text>
          ) : (
            <Text style={styles.score}>
              You {me.kills} · Lead {leaderKills} / {state.settings.scoreLimit}
            </Text>
          )}
        </View>
        <View style={[styles.hudBox, { alignItems: 'flex-end' }]}>
          <Text style={styles.hudLabel}>{weapon.name.toUpperCase()}</Text>
          <Text style={[styles.hudNum, me.reloading && { color: colors.amber }]}>
            {me.reloading ? 'RELOADING' : `${me.ammo} / ${weapon.magazine}`}
          </Text>
        </View>
      </View>

      {/* Toasts + Tag Card */}
      <View style={styles.toasts} pointerEvents="none">
        {toasts.map((t) => (
          <Text key={t.id} style={[styles.toast, { color: t.color }]}>
            {t.text}
          </Text>
        ))}
      </View>
      {tag && Date.now() - tag.at < 2500 && (
        <View style={styles.tagCard} pointerEvents="none">
          <Text style={styles.tagSmall}>TAG CARD</Text>
          <Text style={styles.tagName}>Hit by {tag.by}</Text>
        </View>
      )}

      {/* Controls */}
      <Pressable
        accessibilityLabel="Aim"
        onPressIn={() => setAim(true)}
        onPressOut={() => setAim(false)}
        style={[styles.btnRound, styles.aimBtn, aimed && { backgroundColor: 'rgba(157,255,74,0.35)' }]}
      >
        <Text style={styles.btnTxt}>AIM</Text>
      </Pressable>
      <Pressable
        accessibilityLabel="Fire"
        onPressIn={startFiring}
        onPressOut={stopFiring}
        style={[styles.btnRound, styles.fireBtn, !canAct && { opacity: 0.35 }]}
      >
        <Text style={[styles.btnTxt, { fontSize: 22 }]}>FIRE</Text>
      </Pressable>
      <Pressable
        accessibilityLabel="Reload"
        onPress={() => client.send({ t: 'reload' })}
        style={[styles.btnRound, styles.reloadBtn]}
      >
        <Text style={styles.btnTxt}>↻</Text>
      </Pressable>
      <Pressable accessibilityLabel="Recentre aim" onPress={() => aim.recentre()} style={styles.recentre}>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>RECENTRE</Text>
      </Pressable>

      {/* Phase overlays */}
      {countdown && (
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.big}>{Math.max(0, Math.ceil((state.countdownEndsAt - now) / 1000))}</Text>
          <Text style={styles.overlayText}>Aim at the CENTRE of the ring — your aim locks in at GO.</Text>
          {me.team && <Text style={[styles.overlayText, { color: teamColor(me.team) }]}>Team {teamName(me.team)}</Text>}
        </View>
      )}
      {live && !me.alive && (
        <View style={styles.overlay} pointerEvents="none">
          <Text style={[styles.big, { color: colors.red, fontSize: 42 }]}>ELIMINATED</Text>
          <Text style={styles.overlayText}>Respawn in {Math.ceil(respawnIn / 1000)}…</Text>
        </View>
      )}
      {client.getSnapshot().status === 'reconnecting' && (
        <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.7)' }]}>
          <Text style={styles.overlayText}>Reconnecting…</Text>
          <Button label="Leave match" kind="ghost" onPress={() => client.leave()} />
        </View>
      )}
    </View>
  );
}

function Marker(props: {
  p: PlayerView;
  me: PlayerView;
  myPos: { x: number; y: number };
  radius: number;
  yaw: number;
  width: number;
  height: number;
  now: number;
}) {
  const { p, me, myPos, yaw, width, height } = props;
  const pos = spotPosition(p.spot!, props.radius);
  const delta = wrapAngle(bearing(myPos, pos) - yaw); // + = target is to our left
  const ally = !!me.team && me.team === p.team;
  const col = ally ? colors.cyan : p.team ? teamColor(p.team) : SPOT_COLORS[p.spot!]!;
  const dist = Math.hypot(pos.x - myPos.x, pos.y - myPos.y);
  const half = HFOV / 2;
  const dimmed = !p.alive;

  if (Math.abs(delta) > half) {
    const left = delta > 0;
    return (
      <View style={[styles.edge, left ? { left: 8 } : { right: 8 }, { top: height / 2 - 14, opacity: dimmed ? 0.3 : 1 }]}>
        <Text style={{ color: col, fontWeight: '800' }}>
          {left ? '◀ ' : ''}
          {p.name}
          {left ? '' : ' ▶'}
        </Text>
      </View>
    );
  }
  const x = width / 2 - (delta / HFOV) * width;
  return (
    <View style={[styles.marker, { left: x - 60, top: height / 2 - 60, opacity: dimmed ? 0.25 : 1 }]}>
      <View style={[styles.diamond, { borderColor: col }]} />
      <Text style={[styles.mName, { color: col }]}>
        {p.name}
        {ally ? ' · ALLY' : ''}
      </Text>
      <View style={styles.mHealthTrack}>
        <View style={{ width: `${p.health}%`, height: '100%', backgroundColor: col }} />
      </View>
      <Text style={styles.mDist}>{dist.toFixed(1)} m{p.protectedUntil > props.now ? ' · shielded' : ''}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  crossWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  reticle: { borderWidth: 2, borderColor: colors.cyan },
  hitX: { position: 'absolute' },
  shield: { borderWidth: 6, borderColor: 'rgba(34,227,255,0.5)' },
  top: { position: 'absolute', top: 10, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  hudBox: { backgroundColor: 'rgba(7,11,22,0.6)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, minWidth: 130 },
  hudLabel: { color: colors.dim, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  hudNum: { color: colors.text, fontSize: 20, fontWeight: '900' },
  healthTrack: { height: 8, backgroundColor: '#20294a', borderRadius: 4, overflow: 'hidden', marginVertical: 3 },
  healthFill: { height: '100%' },
  timer: { color: colors.text, fontSize: 26, fontWeight: '900' },
  score: { color: colors.text, fontSize: 13, fontWeight: '700' },
  toasts: { position: 'absolute', top: 70, left: 0, right: 0, alignItems: 'center' },
  toast: { backgroundColor: 'rgba(7,11,22,0.7)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 8, marginBottom: 4, fontWeight: '800' },
  tagCard: {
    position: 'absolute',
    top: '30%',
    alignSelf: 'center',
    backgroundColor: 'rgba(255,69,96,0.9)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
  },
  tagSmall: { color: '#fff', fontSize: 10, fontWeight: '900', letterSpacing: 2 },
  tagName: { color: '#fff', fontSize: 18, fontWeight: '900' },
  btnRound: {
    position: 'absolute',
    backgroundColor: 'rgba(7,11,22,0.55)',
    borderColor: colors.cyan,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aimBtn: { left: 40, bottom: 30, width: 96, height: 96, borderRadius: 48 },
  fireBtn: { right: 40, bottom: 30, width: 120, height: 120, borderRadius: 60, borderColor: colors.magenta },
  reloadBtn: { right: 180, bottom: 44, width: 60, height: 60, borderRadius: 30, borderColor: colors.amber },
  btnTxt: { color: colors.text, fontWeight: '900', fontSize: 16 },
  recentre: {
    position: 'absolute',
    left: 16,
    top: 80,
    backgroundColor: 'rgba(7,11,22,0.6)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  big: { color: colors.text, fontSize: 96, fontWeight: '900' },
  overlayText: { color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  marker: { position: 'absolute', width: 120, alignItems: 'center' },
  diamond: { width: 34, height: 34, borderWidth: 3, transform: [{ rotate: '45deg' }], marginBottom: 14 },
  mName: { fontWeight: '900', fontSize: 13 },
  mHealthTrack: { width: 70, height: 5, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 3, overflow: 'hidden', marginTop: 2 },
  mDist: { color: '#fff', fontSize: 10, marginTop: 2 },
  edge: { position: 'absolute', backgroundColor: 'rgba(7,11,22,0.6)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
});
