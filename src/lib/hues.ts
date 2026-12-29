/**
 * The six category colours of the design system. A project or area keeps one of
 * them everywhere. What is stored stays a plain hex colour, so older choices
 * still work: each is shown as the nearest of the six.
 */
export const HUES = [
  { id: "rose", name: "Rose", hex: "#a8316f" },
  { id: "vermilion", name: "Vermilion", hex: "#a63a24" },
  { id: "bronze", name: "Bronze", hex: "#7a4e08" },
  { id: "green", name: "Green", hex: "#23693a" },
  { id: "blue", name: "Blue", hex: "#2f4f8a" },
  { id: "indigo", name: "Indigo", hex: "#4f40b5" },
] as const;
export type Hue = (typeof HUES)[number]["id"];

/** Hue angle of #rrggbb, or null for a grey or anything unreadable. */
function angle(hex: string): number | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d < 0.08) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** The nearest of the six, or null when there is no colour to follow. */
export function hueOf(colour: string | null | undefined): Hue | null {
  const a = colour ? angle(colour) : null;
  if (a == null) return null;
  if (a < 22 || a >= 345) return "vermilion";
  if (a < 65) return "bronze";
  if (a < 175) return "green";
  if (a < 235) return "blue";
  if (a < 290) return "indigo";
  return "rose";
}

/** Class that sets --rj-hue and --rj-hue-soft; empty for none. */
export const hueClass = (colour: string | null | undefined): string => {
  const h = hueOf(colour);
  return h ? `rj-hue-${h}` : "";
};
