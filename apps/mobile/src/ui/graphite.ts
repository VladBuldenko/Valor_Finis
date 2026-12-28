// Semantic roles. Keep money math and translated copy outside visual tokens.
export const graphite = {
  color: {
    canvas: "#F3F4F6", surface: "#FFFFFF", ink: "#252930", muted: "#59616D",
    divider: "#E7E9ED", outline: "#747B86", goal: "#24694F",
    attention: "#89551F", danger: "#A63338", assistant: "#655093",
  },
  space: [0, 4, 8, 12, 16, 20, 24, 32],
  radius: { control: 13, card: 26, floatingNav: 26 },
  type: { caption: 12, body: 16, title: 20, heading: 27, amount: 38 },
  minTarget: 48,
  controlGap: 8,
} as const;
