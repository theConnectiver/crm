/**
 * The four pastel pairs of the design (blue, orange, turquoise, pink): a
 * calendar keeps one for all its events, in its list position.
 */
export const TONES = [
  {
    chip: "bg-pastel-1 text-pastel-1-foreground",
    dot: "bg-pastel-1-foreground",
  },
  {
    chip: "bg-pastel-2 text-pastel-2-foreground",
    dot: "bg-pastel-2-foreground",
  },
  {
    chip: "bg-pastel-3 text-pastel-3-foreground",
    dot: "bg-pastel-3-foreground",
  },
  {
    chip: "bg-pastel-4 text-pastel-4-foreground",
    dot: "bg-pastel-4-foreground",
  },
] as const;

export type Tone = (typeof TONES)[number];

export const toneAt = (index: number): Tone => TONES[index % TONES.length]!;
