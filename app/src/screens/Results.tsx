import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, H, P } from '../components/ui';
import { Screen } from './Menu';
import { useGame } from '../game';
import { colors, teamColor, teamName } from '../theme';
import { useOrientationLock } from '../util';

export function Results() {
  useOrientationLock(false);
  const { state, me, isHost, client } = useGame();
  const res = state?.results;
  if (!state || !me || !res) return null;

  const mine = res.standings.find((s) => s.playerId === me.id);
  let headline = 'Match over';
  let color: string = colors.text;
  if (res.reason === 'forfeit') headline = 'Opponents left the match';
  if (res.winnerTeam && res.winnerTeam !== 'draw') {
    headline = `Team ${teamName(res.winnerTeam)} wins!`;
    color = teamColor(res.winnerTeam);
  } else if (res.winnerTeam === 'draw') {
    headline = 'Draw!';
  } else if (mine) {
    if (mine.rank === 1) {
      headline = res.standings.filter((s) => s.rank === 1).length > 1 ? 'Tie for first!' : 'You win!';
      color = colors.lime;
    } else headline = `You placed #${mine.rank}`;
  }

  return (
    <Screen>
      <Text style={[styles.headline, { color }]}>{headline}</Text>
      {res.teamScores && (
        <Text style={styles.teamScore}>
          <Text style={{ color: teamColor('A') }}>Cyan {res.teamScores.A}</Text>
          <Text style={{ color: colors.dim }}>  —  </Text>
          <Text style={{ color: teamColor('B') }}>{res.teamScores.B} Magenta</Text>
        </Text>
      )}
      <Card>
        <H>Standings</H>
        <View style={[styles.row, { opacity: 0.6 }]}>
          <Text style={[styles.cell, { flex: 0.4 }]}>#</Text>
          <Text style={[styles.cell, { flex: 2 }]}>Player</Text>
          <Text style={styles.cell}>Tags</Text>
          <Text style={styles.cell}>Out</Text>
          <Text style={styles.cell}>Acc.</Text>
        </View>
        {res.standings.map((s) => (
          <View key={s.playerId} style={styles.row}>
            <Text style={[styles.cell, { flex: 0.4, fontWeight: '900' }]}>{s.rank}</Text>
            <Text style={[styles.cell, { flex: 2, color: s.team ? teamColor(s.team) : colors.text, fontWeight: s.playerId === me.id ? '900' : '600' }]}>
              {s.name}
            </Text>
            <Text style={styles.cell}>{s.kills}</Text>
            <Text style={styles.cell}>{s.deaths}</Text>
            <Text style={styles.cell}>{s.shots ? Math.round((s.hits / s.shots) * 100) : 0}%</Text>
          </View>
        ))}
      </Card>
      {isHost ? (
        <Button label="Rematch (back to lobby)" onPress={() => client.send({ t: 'rematch' })} />
      ) : (
        <P dim>Waiting for the host to start a rematch…</P>
      )}
      <View style={{ height: 10 }} />
      <Button label="Leave room" kind="ghost" onPress={() => client.leave()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  headline: { fontSize: 34, fontWeight: '900', marginTop: 10, marginBottom: 6 },
  teamScore: { fontSize: 20, fontWeight: '800', marginBottom: 14 },
  row: { flexDirection: 'row', paddingVertical: 6 },
  cell: { flex: 1, color: colors.text, fontSize: 15 },
});
