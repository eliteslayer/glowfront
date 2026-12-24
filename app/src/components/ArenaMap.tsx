import React from 'react';
import { StyleSheet, Text, Pressable, View } from 'react-native';
import { MAX_SPOTS, spotPosition, spotTeam, type PlayerView, type GameMode } from '../../../shared/src/index';
import { colors, SPOT_COLORS, teamColor } from '../theme';

/** Top-down hexagon of player spots. Pass `onPick` to let players choose a spot. */
export function ArenaMap(props: {
  size: number;
  players: PlayerView[];
  mode: GameMode;
  meId: string;
  onPick?: (spot: number) => void;
  highlight?: number[];
  mySpot?: number | null;
}) {
  const { size } = props;
  const r = size * 0.36;
  const node = size * 0.2;
  const taken = new Map<number, PlayerView>();
  props.players.forEach((p) => p.spot !== null && taken.set(p.spot, p));
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.ring,
          { width: r * 2, height: r * 2, borderRadius: r, left: size / 2 - r, top: size / 2 - r },
        ]}
      />
      <View style={[styles.centre, { left: size / 2 - 6, top: size / 2 - 6 }]} />
      {Array.from({ length: MAX_SPOTS }, (_, spot) => {
        const pos = spotPosition(spot, 1);
        const p = taken.get(spot);
        const col = props.mode === 'teams' ? teamColor(spotTeam(spot)) : SPOT_COLORS[spot]!;
        const mine = p?.id === props.meId;
        const hl = props.highlight?.includes(spot);
        return (
          <Pressable
            key={spot}
            disabled={!props.onPick || (!!p && !mine)}
            onPress={() => props.onPick?.(spot)}
            accessibilityLabel={`Spot ${spot + 1}${p ? ` taken by ${p.name}` : ' free'}`}
            style={[
              styles.node,
              {
                width: node,
                height: node,
                borderRadius: node / 2,
                left: size / 2 + pos.x * r - node / 2,
                top: size / 2 - pos.y * r - node / 2,
                borderColor: col,
                backgroundColor: p ? col : 'transparent',
                borderWidth: hl || mine ? 4 : 2,
                opacity: p || props.onPick || hl ? 1 : 0.5,
              },
            ]}
          >
            <Text style={{ color: p ? colors.bg : col, fontWeight: '800', fontSize: node * 0.4 }}>
              {p ? p.name.slice(0, 2).toUpperCase() : spot + 1}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
  centre: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: colors.amber },
  node: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
