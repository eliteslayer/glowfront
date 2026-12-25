import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export interface Settings {
  name: string;
  serverUrl: string;
  haptics: boolean;
  /** Turns off full-screen flashes and strobing effects (photosensitivity). */
  reduceFlashes: boolean;
  ageConfirmed: boolean;
}

export const DEFAULT_SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? 'wss://glowfront-server-535180937153.us-east1.run.app';

const DEFAULTS: Settings = {
  name: '',
  serverUrl: DEFAULT_SERVER_URL,
  haptics: true,
  reduceFlashes: false,
  ageConfirmed: false,
};

const KEY = 'glowfront.settings.v1';

interface Ctx {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => void;
}

const SettingsContext = createContext<Ctx>({ settings: DEFAULTS, loaded: false, update: () => {} });

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) setSettings({ ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo(() => ({ settings, loaded, update }), [settings, loaded, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export const useSettings = () => useContext(SettingsContext);
