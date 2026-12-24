import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '../theme';

export function Button(props: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const kind = props.kind ?? 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.btn,
        kind === 'primary' && { backgroundColor: colors.cyan },
        kind === 'danger' && { backgroundColor: colors.red },
        kind === 'ghost' && { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
        props.disabled && { opacity: 0.4 },
        pressed && { opacity: 0.75 },
        props.style,
      ]}
    >
      <Text style={[styles.btnText, kind === 'ghost' && { color: colors.text }]}>{props.label}</Text>
    </Pressable>
  );
}

export function Chip(props: { label: string; selected?: boolean; onPress?: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!props.selected, disabled: !!props.disabled }}
      disabled={props.disabled || !props.onPress}
      onPress={props.onPress}
      style={[styles.chip, props.selected && styles.chipOn, props.disabled && { opacity: 0.5 }]}
    >
      <Text style={[styles.chipText, props.selected && { color: colors.bg }]}>{props.label}</Text>
    </Pressable>
  );
}

export function Card(props: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, props.style]}>{props.children}</View>;
}

export function H(props: { children: React.ReactNode }) {
  return <Text style={styles.h}>{props.children}</Text>;
}

export function P(props: { children: React.ReactNode; dim?: boolean }) {
  return <Text style={[styles.p, props.dim && { color: colors.dim }]}>{props.children}</Text>;
}

const styles = StyleSheet.create({
  btn: { paddingVertical: 14, paddingHorizontal: 20, borderRadius: 12, alignItems: 'center' },
  btnText: { color: colors.bg, fontWeight: '800', fontSize: 16, letterSpacing: 0.5 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 8,
    marginBottom: 8,
  },
  chipOn: { backgroundColor: colors.cyan, borderColor: colors.cyan },
  chipText: { color: colors.text, fontWeight: '700' },
  card: { backgroundColor: colors.panel, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 14 },
  h: { color: colors.text, fontSize: 13, fontWeight: '800', letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 10 },
  p: { color: colors.text, fontSize: 15, lineHeight: 22 },
});
