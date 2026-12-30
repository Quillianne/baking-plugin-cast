/** The parts of the `baking.replays` contract that are used here. */

export const REPLAYS = "baking.replays@1";

export type ReplayMoment = {
  kind: "goal" | "save" | "shot" | "crossbar" | "demolition" | "highlight";
  seconds: number;
  player: string | null;
  team: number | null;
  /** Who passed for a goal, who shot for a save, who was demolished. */
  other: string | null;
  epic: boolean;
};

export interface ReplayAnalysis {
  title: string | null;
  seconds: number | null;
  framesPerSecond: number | null;
  events: ReplayMoment[];
}

/** The start of a moment, and who made it. */
export interface MomentPlace {
  seconds: number;
  player: string | null;
  team: number | null;
}

export interface ReplayInfo {
  name: string;
  title: string | null;
  savedAt: number;
  score: [number, number] | null;
}

/** `offline`, `missing`, `refused` or `commands`: what the user may solve. */
export type Problem = "offline" | "missing" | "refused" | "commands";
export type Answer<T> = { value: T; problem: null } | { value: null; problem: Problem };
