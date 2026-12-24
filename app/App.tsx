import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsProvider, useSettings } from './src/settings';
import { useGame } from './src/game';
import { About, Home, HowToPlay, LegalGate, SettingsScreen, type MenuRoute } from './src/screens/Menu';
import { Lobby } from './src/screens/Lobby';
import { Calibrate } from './src/screens/Calibrate';
import { Game } from './src/screens/Game';
import { Results } from './src/screens/Results';
import { colors } from './src/theme';
import { useOrientationLock } from './src/util';

function Root() {
  const { settings, loaded } = useSettings();
  const { state, status, client } = useGame();
  const [route, setRoute] = useState<MenuRoute>('home');
  const [calibrating, setCalibrating] = useState(false);

  // Leaving the room (or being kicked back to the menu) resets transient UI state.
  useEffect(() => {
    if (!state) setCalibrating(false);
  }, [state]);

  if (!loaded) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.cyan} />
      </View>
    );
  }
  if (!settings.ageConfirmed) return <LegalGate />;

  if (state && status !== 'idle') {
    if (state.phase === 'countdown' || state.phase === 'live') return <Game />;
    if (state.phase === 'finished') return <Results />;
    if (calibrating) return <Calibrate onDone={() => setCalibrating(false)} />;
    return <PortraitLobby onCalibrate={() => setCalibrating(true)} />;
  }

  void client;
  switch (route) {
    case 'howto':
      return <HowToPlay back={() => setRoute('home')} />;
    case 'settings':
      return <SettingsScreen back={() => setRoute('home')} />;
    case 'about':
      return <About back={() => setRoute('home')} />;
    default:
      return <Home go={setRoute} />;
  }
}

function PortraitLobby(props: { onCalibrate: () => void }) {
  useOrientationLock(false);
  return <Lobby onCalibrate={props.onCalibrate} />;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <StatusBar style="light" />
        <Root />
      </SettingsProvider>
    </SafeAreaProvider>
  );
}
