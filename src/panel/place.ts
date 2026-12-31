/** What a PC is doing, for the caster who chooses the one to control. */

import type { GameState } from "@bakingcore/sdk";

export interface Place {
  kind: "noGame" | "noMatch" | "replay" | "spectator" | "player" | "unknown";
  /** Who plays there, or whom its camera is on. */
  who: string | null;
  /** The camera of a spectator is on the ball. */
  ball: boolean;
  paused: boolean;
  /** The match is over, but still open. */
  ended: boolean;
}

export function placeOf(game: GameState | undefined, replay: boolean, paused: boolean): Place {
  const place: Place = { kind: "noGame", who: null, ball: false, paused: false, ended: false };
  if (game?.connection !== "connected") return place;
  const { match } = game;
  if (!match) return { ...place, kind: "noMatch" };
  const kind = replay || match.savedReplay ? "replay" : match.perspective;
  const own = match.players.find(({ shortcut }) => shortcut === match.localPlayer);
  return {
    kind,
    who: (kind === "player" ? own?.name : kind === "unknown" ? null : match.target?.name) || null,
    ball: kind === "spectator" && match.target === null,
    paused,
    ended: kind !== "replay" && (match.phase === "ended" || match.phase === "podium"),
  };
}
