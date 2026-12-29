import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { parseHeader } from "../src/replay-file.ts";
import { ReplayFolders, gameFolders } from "../src/replay-folder.ts";
import { replayBytes } from "./replay-bytes.ts";

const root = await mkdtemp(join(tmpdir(), "cast-"));
after(() => rm(root, { recursive: true }));

test("reads the header of a replay", () => {
  const goals = [
    { frame: 600, player: "Brioche", team: 0 },
    { frame: 2700, player: "Größe ⚡", team: 1 },
  ];
  const highlights = [1200, 4000];
  const players = [
    { name: "Brioche", team: 0, bot: false, score: 420, goals: 1, assists: 0, saves: 2, shots: 3 },
    { name: "Flan", team: 1, bot: true, score: 90, goals: 0, assists: 1, saves: 0, shots: 0 },
  ];
  const file = replayBytes({ title: "Finale é", score: [1, 1], goals, highlights, players });
  assert.deepEqual(parseHeader(file), {
    title: "Finale é",
    map: "Stadium_P",
    score: [1, 1],
    frames: 9000,
    framesPerSecond: 30,
    goals,
    highlights,
    players,
  });
});

test("a score of zero and a title may be missing", () => {
  const header = parseHeader(replayBytes({ score: [0, 3] }));
  assert.equal(header.title, null);
  assert.deepEqual(header.score, [0, 3]);
});

test("refuses a file that is cut short", () => {
  assert.throws(() => parseHeader(replayBytes({}).subarray(0, 100)), /cut short/);
});

test("lists the most recent replays first, from every folder", async () => {
  const folders = gameFolders(root, undefined).slice(0, 2);
  const [steam, epic] = folders as [string, string];
  await mkdir(steam, { recursive: true });
  await mkdir(epic, { recursive: true });
  const save = async (path: string, bytes: Buffer, seconds: number) => {
    await writeFile(path, bytes);
    await utimes(path, seconds, seconds);
  };
  await save(join(steam, "old.replay"), replayBytes({ title: "Old" }), 1000);
  await save(join(epic, "new.replay"), replayBytes({ title: "New" }), 3000);
  await save(join(steam, "broken.replay"), Buffer.from("not a replay at all"), 2000);
  await save(join(steam, "notes.txt"), Buffer.from("hello"), 4000);

  const replays = new ReplayFolders();
  const all = await replays.list([...folders, join(root, "missing")], 10);
  assert.deepEqual(
    all.map(({ file, header }) => [file, header?.title]),
    [
      ["new", "New"],
      ["broken", undefined],
      ["old", "Old"],
    ],
  );
  assert.equal((await replays.list(folders, 1)).length, 1);
  assert.equal((await replays.find(folders, "OLD"))?.header?.title, "Old");
  assert.equal(await replays.find(folders, "nothing"), null);

  // The same file saved again is read again.
  await save(join(steam, "old.replay"), replayBytes({ title: "Renamed" }), 5000);
  assert.equal((await replays.find(folders, "old"))?.header?.title, "Renamed");
});
