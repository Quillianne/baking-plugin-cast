/** The types of `contracts/cast.json`. */

import type { CameraView } from "@bakingcore/sdk";
import type { PlayerResult } from "./replay-file.ts";

export const CONTRACT = "baking.cast@1";

export interface CastState {
  match: boolean;
  camera: boolean;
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

export interface Moment {
  id: number;
  kind: "goal" | "mark";
  seconds: number;
  player: string | null;
  team: number | null;
}

/** A moment that the game kept in the file, without saying what it is. */
export interface Highlight {
  id: number;
  seconds: number;
}

export interface Timeline {
  title: string | null;
  seconds: number | null;
  /** Turns the frame that the game gives into the seconds used here. */
  framesPerSecond: number;
  moments: Moment[];
  /** Apart from the moments, whose kinds others already rely on. */
  highlights: Highlight[];
  /** At the end of the match. Empty when the file was not found. */
  players: PlayerResult[];
}

export interface Settings {
  hideHud: boolean;
  leadSeconds: number;
  replayFolder: string | null;
  showHighlights: boolean;
}

export interface ReplayChoice {
  file: string;
  name: string;
  savedAt: number;
  score: [number, number] | null;
  map: string | null;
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
  listReplays: void;
  loadReplay: { file: string };
  seek: { seconds: number };
  skip: { seconds: number };
  setSpeed: { speed: number };
  goToMoment: { id: number };
  addMark: void;
  removeMark: { id: number };
  configure: Partial<Settings>;
  setTarget: { source: string };
}
