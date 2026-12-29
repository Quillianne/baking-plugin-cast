/** Finds the replays of a game that runs on another PC, through BakingCore. */

import { win32 } from "node:path";
import { parseHeader } from "./replay-file.ts";
import { nameOf, type SavedReplay } from "./replay-folder.ts";

/** What BakingCore says of the replays of another PC. */
export interface ReplaySource {
  /** The most recent first. */
  list(source: string): Promise<{ name: string; savedAt: number }[]>;
  /** The beginning of the file, in base64. */
  header(name: string, source: string): Promise<string>;
}

export class LinkedReplays {
  readonly #outside: ReplaySource;
  /** Headers already received, by PC and name. */
  readonly #known = new Map<string, SavedReplay>();

  constructor(outside: ReplaySource) {
    this.#outside = outside;
  }

  async list(source: string, limit: number): Promise<SavedReplay[]> {
    const replays = await this.#outside.list(source);
    return Promise.all(
      replays.slice(0, limit).map(async ({ name, savedAt }) => {
        const key = `${source} ${name}`;
        const known = this.#known.get(key);
        if (known?.savedAt === savedAt) {
          return known;
        }
        const replay = await this.#read(source, name, savedAt);
        // The connection may have been cut: a missing header is asked again.
        if (replay.header) {
          this.#known.set(key, replay);
        }
        return replay;
      }),
    );
  }

  /** The replay that the game calls by this name. */
  async find(source: string, name: string): Promise<SavedReplay | null> {
    const replay = await this.#read(source, nameOf(win32.basename(name)), 0);
    return replay.header ? replay : null;
  }

  async #read(source: string, file: string, savedAt: number): Promise<SavedReplay> {
    // A replay that this cannot read may still open in the game.
    const header = await this.#outside
      .header(file, source)
      .then((text) => parseHeader(Buffer.from(text, "base64")))
      .catch(() => null);
    return { file, path: null, savedAt, header };
  }
}
