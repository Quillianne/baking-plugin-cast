/** Long enough for the game to give a new position, even in slow motion. */
const STILL_MS = 1000;
/** Once the game said that it is paused, less is needed to believe it. */
const SAID_MS = 500;
/** One change alone is a move in a paused replay, which stays paused. */
const MOVES = 3;

/**
 * Whether a replay is paused, from its position. The game only says when a pause
 * starts or ends: one that began earlier, or before the game opened the replay
 * again, is not known otherwise.
 */
export class Stillness {
  #position: number | null = null;
  #since = 0;
  #paused = false;
  /** Changes that follow each other since the last pause. */
  #moves = 0;

  /** Null when no replay is open. */
  see(position: number | null, now: number): void {
    if (position === this.#position) return;
    const goesOn = this.#position !== null && now - this.#since < SAID_MS;
    this.#position = position;
    // The game may only be opening the replay again.
    if (position === null) return;
    this.#moves = goesOn ? this.#moves + 1 : 1;
    if (this.#moves >= MOVES) this.#paused = false;
    this.#since = now;
  }

  isPaused(said: boolean, now: number): boolean {
    if (this.#position === null) return said;
    if (now - this.#since >= (said ? SAID_MS : STILL_MS)) this.#paused = true;
    return this.#paused;
  }
}
