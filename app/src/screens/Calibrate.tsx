import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArenaMap } from '../components/ArenaMap';
import { CameraBackdrop } from '../components/CameraBackdrop';
import { Button } from '../components/ui';
import { aim, useGame } from '../game';
import { colors } from '../theme';
import { useOrientationLock } from '../util';

/** Two-point aim calibration, shown full-screen in landscape over the live camera. */
export function Calibrate(props: { onDone: () => void }) {
  useOrientationLock(true);
  const { state, me, client } = useGame();
  const [step, setStep] = useState<1 | 2>(1);
  const [message, setMessage] = useState<string | null>(null);
  const [noSensor, setNoSensor] = useState(false);

  useEffect(() => {
    let alive = true;
    aim.start().then((ok) => {
      if (alive && !ok) setNoSensor(true);
    });
    if (me?.spot != null) aim.beginCalibration(me.spot);
    return () => {
      alive = false;
      aim.cancelCalibration();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!state || !me || me.spot === null) return null;
  const next = (me.spot + 1) % 6;

  const confirm = () => {
    setMessage(null);
    if (step === 1) {
      aim.captureCentre();
      setStep(2);
    } else if (aim.captureNeighbour()) {
      client.send({ t: 'calibrated', value: true });
      props.onDone();
    } else {
      setMessage('Turn further to the right until you face the next spot, then tap again.');
    }
  };

  return (
    <View style={styles.root}>
      <CameraBackdrop />
      <View style={styles.cross} pointerEvents="none">
        <View style={styles.h} />
        <View style={styles.v} />
      </View>
      <View style={styles.panel}>
        <Text style={styles.step}>CALIBRATE · STEP {step} OF 2</Text>
        <Text style={styles.text}>
          {step === 1
            ? `Stand on spot ${me.spot + 1}. Hold your phone sideways and aim at the centre of the ring.`
            : `Now turn on the spot to the right and aim at spot ${next + 1} (about 60° round the ring).`}
        </Text>
        {noSensor && <Text style={styles.err}>Motion sensors are not available on this device.</Text>}
        {message && <Text style={styles.err}>{message}</Text>}
        <View style={{ marginTop: 10 }}>
          <Button label={step === 1 ? 'Aiming at centre' : 'Aiming at next spot'} disabled={noSensor} onPress={confirm} />
          <View style={{ height: 8 }} />
          <Button label="Cancel" kind="ghost" onPress={props.onDone} />
        </View>
      </View>
      <View style={styles.map}>
        <ArenaMap
          size={150}
          players={state.players}
          mode={state.settings.mode}
          meId={me.id}
          highlight={step === 2 ? [me.spot, next] : [me.spot]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  panel: {
    position: 'absolute',
    left: 24,
    top: 20,
    bottom: 20,
    width: '42%',
    backgroundColor: 'rgba(7,11,22,0.85)',
    borderRadius: 16,
    padding: 16,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  step: { color: colors.cyan, fontWeight: '900', letterSpacing: 1.5, marginBottom: 8 },
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  err: { color: colors.amber, marginTop: 8, fontWeight: '700' },
  map: { position: 'absolute', right: 24, top: 20, backgroundColor: 'rgba(7,11,22,0.8)', borderRadius: 16, padding: 8 },
  cross: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  h: { position: 'absolute', width: 44, height: 2, backgroundColor: colors.cyan },
  v: { position: 'absolute', width: 2, height: 44, backgroundColor: colors.cyan },
});
