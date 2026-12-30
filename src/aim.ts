/**
 * Makes sure that the camera goes where it was asked to go.
 *
 * The game drops what comes while it opens a replay, also again after a move, without
 * a word. So this waits until the players are there, then asks again as long as the
 * game does not show it.
 */

import type { CameraView, Command, Match } from "@bakingcore/sdk";

/** `null` for the ball. */
export type Shot = { player: number | null } | { view: CameraView };

/** The game needs a moment once the replay is there. */
export const SETTLE_MS = 400;
const AGAIN_MS = 1500;
const TRIES = 3;
/** After that, nobody expects it any more. */
const LASTS_MS = 10_000;

export function commandOf(shot: Shot): Command {
  if ("view" in shot) return { Command: "ChangePOV", Data: { Perspective: shot.view } };
  return { Command: "ChangePOV", Data: { Focus: shot.player === null ? "Ball" : String(shot.player) } };
}

interface Asked {
  shot: Shot;
  at: number;
  tries: number;
  sentAt: number;
}

export class Aim {
  #asked: Asked | null = null;
  /** Since when the camera can move, with the players there. */
  #readySince: number | null = null;
  #seenAt = 0;

  /** The player whom the camera is going to. */
  get player(): number | null {
    return this.#asked && "player" in this.#asked.shot ? this.#asked.shot.player : null;
  }

  get isBusy(): boolean {
    return this.#asked !== null;
  }

  isReady(now: number): boolean {
    return this.#readySince !== null && now - this.#readySince >= SETTLE_MS;
  }

  /** `sent` when the game just received it. */
  ask(shot: Shot, sent: boolean, now: number): void {
    this.#asked = { shot, at: now, tries: sent ? 1 : 0, sentAt: sent ? now : 0 };
  }

  forget(): void {
    this.#asked = null;
  }

  /** Each state of the game, without a match while the camera cannot move. */
  see(match: Match | null, now: number): void {
    this.#seenAt = now;
    const ready = match !== null && match.players.some(({ name }) => name !== "");
    this.#readySince = ready ? (this.#readySince ?? now) : null;
    if (match && this.#asked && this.#asked.tries > 0 && isThere(this.#asked.shot, match)) this.#asked = null;
  }

  /** What to send to the game now. To call often. */
  next(match: Match | null, now: number): Command | null {
    const asked = this.#asked;
    if (!asked) return null;
    if (now - asked.at > LASTS_MS || asked.tries >= TRIES) {
      // The last one is given its chance.
      if (now - asked.sentAt >= AGAIN_MS) this.#asked = null;
      return null;
    }
    if (!match || !this.isReady(now)) return null;
    const { shot } = asked;
    if ("player" in shot && shot.player !== null && !match.players.some(({ shortcut }) => shortcut === shot.player)) return null;
    // A paused replay may send nothing, and then nobody knows what the game shows.
    if (asked.tries > 0 && (now - asked.sentAt < AGAIN_MS || this.#seenAt <= asked.sentAt)) return null;
    asked.tries++;
    asked.sentAt = now;
    return commandOf(shot);
  }
}

/** The game says who is watched, but not how. */
function isThere(shot: Shot, { target }: Match): boolean {
  if ("player" in shot) return (target?.shortcut ?? null) === shot.player;
  // The director always shows someone.
  return shot.view !== "Camera_Director" || target !== null;
}
