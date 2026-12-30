/**
 * Keeps the bar of a replay in place while the game opens this replay again, which
 * it does after a move. The match, its players and the replay itself are then missing
 * for a moment, and the keys would leave and come back under the mouse.
 */

import type { Match } from "@bakingcore/sdk";
import type { Bars } from "./contract.ts";

type Bar = Bars[string];

/** A replay that is not back by then was closed. */
const PATIENCE_MS = 3000;

export class SteadyBar {
  #last: Bar | null = null;
  #players = 0;
  #missingSince: number | null = null;

  see(bar: Bar, match: Match | null, now: number): Bar {
    const players = match?.players.filter(({ name }) => name !== "").length ?? 0;
    if (this.#last?.replay && (!bar.replay || players < this.#players)) {
      this.#missingSince ??= now;
      if (now - this.#missingSince < PATIENCE_MS) return this.#last;
    }
    this.#missingSince = null;
    this.#last = bar;
    this.#players = players;
    return bar;
  }
}
