/** Finds the replays saved by the game. */

import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { PREFIX_BYTES, parseHeader, type ReplayHeader } from "./replay-file.ts";

export interface SavedReplay {
  /** Name of the file, without its extension. This is also its name in the game. */
  file: string;
  /** `null` when it is on another PC, where only the game finds it. */
  path: string | null;
  /** Milliseconds since the Unix epoch. */
  savedAt: number;
  /** `null` when the file could not be understood. */
  header: ReplayHeader | null;
}

const EXTENSION = ".replay";
/** Enough for a long match. A larger size means that this is not a replay. */
const LARGEST_HEADER = 4 * 1024 * 1024;

/** The Steam and Epic versions of the game each have their own folder. */
export function gameFolders(
  home = homedir(),
  oneDrive: string | undefined = process.env.OneDrive,
): string[] {
  const proton = "steamapps/compatdata/252950/pfx/drive_c/users/steamuser/Documents";
  const documents = [
    join(home, "Documents"),
    ...(oneDrive ? [join(oneDrive, "Documents")] : []),
    join(home, ".steam/steam", proton),
  ];
  return documents.flatMap((folder) =>
    ["Demos", "DemosEpic"].map((name) =>
      join(folder, "My Games", "Rocket League", "TAGame", name),
    ),
  );
}

export class ReplayFolders {
  /** Headers already read, by path, with the date of the file. */
  readonly #known = new Map<string, SavedReplay>();

  /** The most recent replays first. Folders that do not exist are skipped. */
  async list(folders: string[], limit: number): Promise<SavedReplay[]> {
    const files = (await Promise.all(folders.map(filesOf))).flat();
    files.sort((a, b) => b.savedAt - a.savedAt);
    return Promise.all(files.slice(0, limit).map((file) => this.#read(file)));
  }

  /** The replay that the game calls by this name. */
  async find(folders: string[], name: string): Promise<SavedReplay | null> {
    const wanted = nameOf(name).toLowerCase();
    const files = (await Promise.all(folders.map(filesOf))).flat();
    const file = files.find(({ path }) => nameOf(path).toLowerCase() === wanted);
    return file ? this.#read(file) : null;
  }

  async #read({ path, savedAt }: File): Promise<SavedReplay> {
    const known = this.#known.get(path);
    if (known?.savedAt === savedAt) {
      return known;
    }
    // A replay that this cannot read may still open in the game.
    const header = await readHeader(path).catch(() => null);
    const replay = { file: nameOf(path), path, savedAt, header };
    this.#known.set(path, replay);
    return replay;
  }
}

interface File {
  path: string;
  savedAt: number;
}

async function filesOf(folder: string): Promise<File[]> {
  const names = await readdir(folder).catch(() => []);
  const replays = names.filter((name) => name.toLowerCase().endsWith(EXTENSION));
  const files = await Promise.all(
    replays.map(async (name) => {
      const path = join(folder, name);
      const details = await stat(path).catch(() => null);
      return details?.isFile() ? { path, savedAt: details.mtimeMs } : null;
    }),
  );
  return files.filter((file) => file !== null);
}

export function nameOf(path: string): string {
  const name = basename(path);
  return name.toLowerCase().endsWith(EXTENSION) ? name.slice(0, -EXTENSION.length) : name;
}

async function readHeader(path: string): Promise<ReplayHeader> {
  const file = await open(path);
  try {
    const read = async (bytes: number) => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(bytes), 0, bytes, 0);
      return buffer.subarray(0, bytesRead);
    };
    const size = (await read(PREFIX_BYTES)).readInt32LE(0);
    if (size <= 0 || size > LARGEST_HEADER) {
      throw new Error("this is not a replay");
    }
    return parseHeader(await read(PREFIX_BYTES + size));
  } finally {
    await file.close();
  }
}
