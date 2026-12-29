/**
 * Reads the beginning of a `.replay` file: its name, score, length and goals.
 *
 * The format is not documented by the game. This follows what the community
 * knows of it, see https://docs.rs/boxcars. Only the header is read, so the
 * game's updates to the rest of the file change nothing here.
 */

export interface ReplayHeader {
  /** Given by the player who saved it. */
  title: string | null;
  map: string | null;
  /** Blue then orange. The game leaves out a score of zero. */
  score: [number, number];
  frames: number;
  framesPerSecond: number;
  goals: { frame: number; player: string; team: number }[];
}

type Value = number | string | Properties[];
type Properties = Map<string, Value>;

/** Bytes to read before the header: its size, then a checksum. */
export const PREFIX_BYTES = 8;

export function parseHeader(file: Buffer): ReplayHeader {
  const reader = new Reader(file, PREFIX_BYTES);
  const major = reader.int();
  const minor = reader.int();
  if (major > 865 && minor > 17) {
    reader.int();
  }
  reader.text();
  const found = reader.properties();

  const number = (from: Properties, key: string) => {
    const value = from.get(key);
    return typeof value === "number" ? value : 0;
  };
  const text = (from: Properties, key: string) => {
    const value = from.get(key);
    return typeof value === "string" && value !== "" ? value : null;
  };
  const goals = found.get("Goals");
  return {
    title: text(found, "ReplayName"),
    map: text(found, "MapName"),
    score: [number(found, "Team0Score"), number(found, "Team1Score")],
    frames: number(found, "NumFrames"),
    framesPerSecond: number(found, "RecordFPS") || 30,
    goals: (Array.isArray(goals) ? goals : []).map((goal) => ({
      frame: number(goal, "frame"),
      player: text(goal, "PlayerName") ?? "",
      team: number(goal, "PlayerTeam"),
    })),
  };
}

class Reader {
  readonly #file: Buffer;
  #at: number;

  constructor(file: Buffer, at: number) {
    this.#file = file;
    this.#at = at;
  }

  int(): number {
    return this.#file.readInt32LE(this.#skip(4));
  }

  /** The length counts the final zero. It is negative for UTF-16. */
  text(): string {
    const length = this.int();
    const bytes = length < 0 ? -length * 2 : length;
    const start = this.#skip(bytes);
    const encoding = length < 0 ? "utf16le" : "latin1";
    return this.#file.toString(encoding, start, start + bytes).replace(/\0+$/, "");
  }

  /**
   * Each value comes with its size, so those that are of no use here are skipped
   * without knowing their format, which changes with the game.
   */
  properties(): Properties {
    const found: Properties = new Map();
    for (let key = this.text(); key !== "None"; key = this.text()) {
      const type = this.text();
      const size = this.int();
      this.#skip(4);
      const value = this.#value(key, type, size);
      if (value !== undefined) {
        found.set(key, value);
      }
    }
    return found;
  }

  #value(key: string, type: string, size: number): Value | undefined {
    switch (type) {
      case "IntProperty":
        return this.int();
      case "FloatProperty":
        return this.#file.readFloatLE(this.#skip(4));
      case "StrProperty":
      case "NameProperty":
        return this.text();
      case "ArrayProperty":
        if (key === "Goals") {
          const list: Properties[] = [];
          for (let left = this.int(); left > 0; left--) {
            list.push(this.properties());
          }
          return list;
        }
        break;
      // The size leaves out what comes before the value of these three.
      case "BoolProperty":
        this.#skip(1);
        break;
      case "StructProperty":
        this.text();
        break;
      case "ByteProperty": {
        const kind = this.text();
        // Old replays give the value alone.
        if (kind === "OnlinePlatform_Steam" || kind === "OnlinePlatform_PS4") {
          return undefined;
        }
        break;
      }
    }
    this.#skip(size);
    return undefined;
  }

  /** Moves forward, and gives the position before that. */
  #skip(bytes: number): number {
    const start = this.#at;
    if (bytes < 0 || start + bytes > this.#file.length) {
      throw new Error("the header is cut short");
    }
    this.#at = start + bytes;
    return start;
  }
}
