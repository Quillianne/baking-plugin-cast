/** The types of `contracts/cast.json`. */

import type { CameraView } from "@bakingcore/sdk";

export const CONTRACT = "baking.cast@1";

export interface CastState {
  match: boolean;
  camera: boolean;
  replay: boolean;
  hud: boolean | null;
  view: CameraView | null;
  speed: number;
}

export interface Moment {
  id: number;
  kind: "goal" | "mark";
  seconds: number;
  player: string | null;
  team: number | null;
}

export interface Timeline {
  title: string | null;
  seconds: number | null;
  moments: Moment[];
}

export interface Settings {
  hideHud: boolean;
  leadSeconds: number;
  replayFolder: string | null;
}

export interface ReplayChoice {
  file: string;
  name: string;
  savedAt: number;
  score: [number, number] | null;
  map: string | null;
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
}
