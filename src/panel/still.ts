/** Long enough for the game to give a new position, even in slow motion. */
const STILL_MS = 1000;
/** Once the game said that it is paused, less is needed to believe it. */
const SAID_MS = 500;

/**
 * Whether a replay is paused, from its position. The game only says when a pause
 * starts or ends: one that began earlier, or before the game opened the replay
 * again, is not known otherwise.
 */
export class Stillness {
  #position: number | null = null;
  #since = 0;

  /** Null when no replay is open. */
  see(position: number | null, now: number): void {
    if (position !== this.#position) {
      this.#position = position;
      this.#since = now;
    }
  }

  isPaused(said: boolean, now: number): boolean {
    if (this.#position === null) return said;
    return now - this.#since >= (said ? SAID_MS : STILL_MS);
  }
}
