export const colors = {
  bg: '#070b16',
  panel: '#101830',
  panelAlt: '#17213f',
  border: '#27345e',
  text: '#eaf1ff',
  dim: '#8d9bc4',
  cyan: '#22e3ff',
  magenta: '#ff3ea5',
  lime: '#9dff4a',
  amber: '#ffbf3c',
  red: '#ff4560',
};

export const teamColor = (team: 'A' | 'B' | null) =>
  team === 'A' ? colors.cyan : team === 'B' ? colors.magenta : colors.lime;

export const teamName = (team: 'A' | 'B') => (team === 'A' ? 'Cyan' : 'Magenta');

/** Distinct colour per spot, used in free-for-all. */
export const SPOT_COLORS = ['#22e3ff', '#ff3ea5', '#9dff4a', '#ffbf3c', '#b388ff', '#ff7a45'];
