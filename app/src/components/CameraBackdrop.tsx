import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button } from '../components/ui';
import { colors } from '../theme';

/** Live camera as the AR backdrop. Falls back to a dark "radar" panel if the camera is unavailable. */
export function CameraBackdrop() {
  const [permission, request] = useCameraPermissions();
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain && !asked) {
      setAsked(true);
      request();
    }
  }, [permission, asked, request]);

  if (permission?.granted) {
    return <CameraView style={StyleSheet.absoluteFill} facing="back" />;
  }
  return (
    <View style={[StyleSheet.absoluteFill, styles.fallback]}>
      {permission && !permission.canAskAgain && (
        <Text style={styles.msg}>Camera access is off. Enable it in system settings to see your room. The game still works without it.</Text>
      )}
      {permission && permission.canAskAgain && !permission.granted && (
        <Button label="Allow camera" kind="ghost" onPress={() => request()} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { backgroundColor: '#05070f', alignItems: 'center', justifyContent: 'center', padding: 24 },
  msg: { color: colors.dim, textAlign: 'center' },
});
