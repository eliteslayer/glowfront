import { useEffect } from 'react';
import * as ScreenOrientation from 'expo-screen-orientation';

/** Lock the screen while mounted; restores portrait when unmounted. */
export function useOrientationLock(landscape: boolean) {
  useEffect(() => {
    ScreenOrientation.lockAsync(
      landscape ? ScreenOrientation.OrientationLock.LANDSCAPE : ScreenOrientation.OrientationLock.PORTRAIT_UP,
    ).catch(() => {});
    return () => {
      if (landscape) ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, [landscape]);
}

export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
