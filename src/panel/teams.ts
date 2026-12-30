/** The colour of a team, and what can be read on it, as the app shows them. */

/** Those of the game, which have their own blue and orange here. */
const STANDARD: Record<string, { ground: string; text: string }> = {
  "#1873ff": { ground: "var(--blue)", text: "var(--paper)" },
  "#c26418": { ground: "var(--orange)", text: "var(--ink)" },
};

export function teamColors(color: string): { ground: string; text: string } {
  return STANDARD[color.toLowerCase()] ?? { ground: color, text: isLight(color) ? "var(--ink)" : "var(--paper)" };
}

/** Black is easier to read than white on this colour, as WCAG counts it. */
function isLight(color: string): boolean {
  const channels = /^#(..)(..)(..)$/.exec(color)?.slice(1) ?? [];
  const [red = 0, green = 0, blue = 0] = channels.map((channel) => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.18;
}
