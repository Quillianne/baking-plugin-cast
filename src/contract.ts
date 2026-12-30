/** The types of `contracts/cast.json`. */

import type { CameraView } from "@bakingcore/sdk";
import type { Look } from "./keys.ts";
import type { ReplayEvent, Tick } from "./replays.ts";

export const CONTRACT = "baking.cast@2";

export interface CastState {
  match: boolean;
  camera: boolean;
  /** The shortcut of the player whom the camera is going to, until the game shows them. */
  wanted: number | null;
  replay: boolean;
  hud: boolean | null;
  view: CameraView | null;
  speed: number;
}

/** The PC that receives the commands, among those that BakingCore follows. */
export interface Target {
  source: string;
  pcs: { source: string; name: string }[];
}

/** What the bar of the Analysis page needs, for each PC. */
export type Bars = Record<string, { replay: boolean; keys: Record<string, Look | null> }>;

/** From the Replays plugin, or added by the user. */
export interface Moment extends Omit<ReplayEvent, "kind"> {
  kind: ReplayEvent["kind"] | "mark";
  /** When its attack began, if that is earlier. */
  start?: number;
  /** What else happened in the same attack. */
  before?: ReplayEvent["kind"][];
  after?: ReplayEvent["kind"][];
}

export interface Timeline {
  title: string | null;
  seconds: number | null;
  /** Turns the frame that the game gives into the seconds used here. */
  framesPerSecond: number;
  /** The clock of the match when it changes, when the Replays plugin knows it. */
  clock?: Tick[];
  moments: Moment[];
}

export interface Settings {
  hideHud: boolean;
  leadSeconds: number;
  /** Every moment, and not only the goals and the marks. */
  showHighlights: boolean;
}

/** The speeds offered for a replay. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4];
export const SKIP_SECONDS = 5;

/** The next speed offered, up or down. */
export function nextSpeed(current: number, step: 1 | -1): number | undefined {
  return step === 1
    ? SPEEDS.find((speed) => speed > current)
    : SPEEDS.findLast((speed) => speed < current);
}

/** What each function receives. */
export interface Inputs {
  followBall: void;
  followPlayer: { shortcut: number };
  setView: { view: CameraView };
  setPaused: { paused: boolean };
  setHud: { visible: boolean };
  seek: { seconds: number };
  skip: { seconds: number };
  setSpeed: { speed: number };
  goToMoment: { id: number };
  addMark: void;
  removeMark: { id: number };
  configure: Partial<Settings>;
  setTarget: { source: string };
}
