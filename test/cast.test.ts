import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setImmediate, setTimeout } from "node:timers/promises";
import type { Command, GameEvent, Match } from "@bakingcore/sdk";
import { Cast } from "../src/cast.ts";
import type { Settings } from "../src/contract.ts";
import type { ReplaySource } from "../src/linked-replays.ts";
import { replayBytes } from "./replay-bytes.ts";

const folder = await mkdtemp(join(tmpdir(), "cast-"));
after(() => rm(folder, { recursive: true }));

function match(changes: Partial<Match> = {}): Match {
  const player = (shortcut: number, team: number) => ({ shortcut, team, name: `P${shortcut}` });
  return {
    key: "a",
    perspective: "spectator",
    joinedInProgress: false,
    savedReplay: null,
    replayPosition: null,
    players: [player(1, 0), player(5, 1)],
    ...changes,
  } as Match;
}

function replay(seconds: number, fileName = "unknown"): Match {
  return match({
    perspective: "unknown",
    savedReplay: { fileName, date: "" },
    replayPosition: { seconds, frame: Math.round(seconds * 30) },
  });
}

function goal(name: string | null): GameEvent {
  const scorer = name === null ? null : { shortcut: 1, name, team: 0 };
  return {
    type: "goalReplayed",
    inReplay: true,
    data: { scorer, speed: name === null ? 0 : 90 },
  } as GameEvent;
}

function start(settings: Partial<Settings> = {}, replays: Partial<ReplaySource> = {}, source?: string) {
  const sent: Command[] = [];
  const changes: string[] = [];
  const cast = new Cast(
    {
      send: async (command) => void sent.push(command),
      changed: (what) => changes.push(what),
      warn: (message) => assert.fail(message),
      folders: [folder],
      replays: {
        list: async () => assert.fail("the game is on this PC"),
        header: async () => assert.fail("the game is on this PC"),
        ...replays,
      },
    },
    settings,
    source,
  );
  const show = (open: Match | null) =>
    cast.update({ connection: "connected", match: open });
  return { cast, sent, changes, show };
}

test("a player cannot move the camera, and is told why", async () => {
  const { cast, sent, show } = start({ hideHud: true });
  await assert.rejects(cast.followBall(), /no match/);
  show(match({ perspective: "player" }));
  await assert.rejects(cast.followBall(), /only moves for a spectator/);
  await assert.rejects(cast.setSpeed({ speed: 2 }), /no replay/);
  assert.deepEqual(sent, [], "and the HUD stays");
  await cast.setPaused({ paused: true });
  assert.deepEqual(sent, [{ Command: "SetMatchPaused", Data: { bPaused: true } }]);
});

test("a spectator follows players and chooses the view", async () => {
  const { cast, sent, show } = start();
  show(match());
  await cast.followPlayer({ shortcut: 5 });
  await cast.setView({ view: "PlayerView" });
  await assert.rejects(cast.followPlayer({ shortcut: 3 }), /shortcut 3/);
  assert.deepEqual(sent, [
    { Command: "ChangePOV", Data: { Focus: "5" } },
    { Command: "ChangePOV", Data: { Perspective: "PlayerView" } },
  ]);
  assert.equal(cast.state.view, "PlayerView");
});

test("shows the view that comes with a player, until another is chosen", async () => {
  for (const open of [match(), replay(20)]) {
    const { cast, changes, show } = start();
    show(open);
    changes.length = 0;
    await cast.followPlayer({ shortcut: 5 });
    assert.equal(cast.state.view, "PlayerView");
    assert.deepEqual(changes, ["state"]);
    await cast.setView({ view: "Fly" });
    assert.equal(cast.state.view, "Fly");
    await cast.followPlayer({ shortcut: 1 });
    await cast.followBall();
    assert.equal(cast.state.view, null);
  }
});

test("forgets what was asked in another match, not after a cut", async () => {
  const { cast, show } = start();
  show(match());
  await cast.setHud({ visible: false });
  show(null);
  show(match());
  assert.equal(cast.state.hud, false);
  show(match({ key: "b" }));
  assert.equal(cast.state.hud, null);
});

test("hides the HUD by itself once per match", async () => {
  const { cast, sent, show } = start({ hideHud: true });
  show(match({ perspective: "unknown" }));
  assert.equal(sent.length, 0);
  show(match());
  show(match());
  await setImmediate();
  assert.deepEqual(sent, [{ Command: "SetHUDVisibility", Data: { bVisible: false } }]);
  await cast.setHud({ visible: true });
  show(match());
  assert.equal(sent.length, 2);
  show(match({ key: "b" }));
  assert.equal(sent.length, 3);
});

test("publishes only what changed", () => {
  const { changes, show } = start();
  show(match());
  show(match());
  assert.deepEqual(changes, ["state"]);
});

test("moves in a replay, even several times before the game answers", async () => {
  const { cast, sent, show } = start();
  show(replay(20));
  await cast.skip({ seconds: -5 });
  await cast.skip({ seconds: -5 });
  await cast.skip({ seconds: -50 });
  await cast.setSpeed({ speed: 0.5 });
  assert.deepEqual(sent, [
    { Command: "SeekReplay", Data: { Frame: 15 * 30 } },
    { Command: "SeekReplay", Data: { Frame: 10 * 30 } },
    { Command: "SeekReplay", Data: { Frame: 0 } },
    { Command: "SetGameSpeed", Data: { Speed: 0.5 } },
  ]);
});

test("goes by the frames, since the time of the game runs ahead", async () => {
  const { cast, sent, show } = start();
  const at = (frame: number | null, seconds: number) =>
    show({ ...replay(0), replayPosition: { frame, seconds } });
  // Taken from a real replay.
  at(8805, 329.76);
  cast.addMark();
  assert.equal(cast.timeline?.moments[0]?.seconds, 293.5);
  await cast.skip({ seconds: 5 });
  await cast.seek({ seconds: 100 });
  at(null, 40);
  await cast.seek({ seconds: 20 });
  assert.deepEqual(
    sent.map((command) => "Data" in command && command.Data),
    [{ Frame: 8955 }, { Frame: 3000 }, { TimeSeconds: 20 }],
  );
});

test("a replay without its name is still the one that was open", async () => {
  const { cast, show } = start();
  show(replay(20, "somewhere"));
  cast.addMark();
  show({ ...replay(25, ""), key: "b" });
  assert.equal(cast.state.replay, true);
  assert.equal(cast.timeline?.title, "somewhere");
  assert.equal(cast.timeline?.moments.length, 1);
});

test("remembers the goals it sees when the file is not found", async () => {
  const { cast, sent, show } = start({ leadSeconds: 4 });
  show(replay(50));
  cast.event(goal("P1"));
  cast.event(goal(null));
  show(replay(50.5));
  cast.event(goal("P1"));
  cast.addMark();
  assert.deepEqual(
    cast.timeline?.moments.map(({ kind, seconds, player }) => [kind, seconds, player]),
    [
      ["goal", 50, "P1"],
      ["mark", 50.5, null],
    ],
  );
  const [first, mark] = cast.timeline?.moments ?? [];
  assert.ok(first && mark);
  await cast.goToMoment(first);
  await cast.goToMoment(mark);
  assert.deepEqual(sent, [
    { Command: "SeekReplay", Data: { Frame: 46 * 30 } },
    { Command: "SeekReplay", Data: { Frame: 50.5 * 30 } },
  ]);
  cast.removeMark(first);
  cast.removeMark(mark);
  assert.equal(cast.timeline?.moments.length, 1);
  show(null);
  assert.equal(cast.timeline, null);
});

test("takes the goals and the length from the file of the replay", async () => {
  const goals = [{ frame: 1500, player: "Brioche", team: 0 }];
  await writeFile(join(folder, "final.replay"), replayBytes({ title: "Final", goals }));
  const { cast, sent, show } = start();
  show(replay(0, "final"));
  cast.addMark();
  while (cast.timeline?.seconds === null) await setTimeout(5);
  const { title, seconds, moments } = cast.timeline ?? assert.fail();
  assert.deepEqual([title, seconds, moments.length], ["Final", 300, 2]);
  show(replay(50, "final"));
  cast.event(goal("Brioche"));
  assert.equal(cast.timeline?.moments.length, 2);
  await cast.goToMoment({ id: moments[1]?.id ?? -1 });
  assert.deepEqual(sent, [{ Command: "SeekReplay", Data: { Frame: 1350 } }]);
});

test("gives the highlights and the players of the file", async () => {
  const players = [
    { name: "Brioche", team: 0, bot: false, score: 420, goals: 1, assists: 0, saves: 2, shots: 3 },
  ];
  const goals = [{ frame: 1500, player: "Brioche", team: 0 }];
  const file = replayBytes({ goals, highlights: [900], players });
  const path = join(folder, "highlights.replay");
  await writeFile(path, file);
  const { cast, sent, show } = start();
  show(replay(0, "highlights"));
  assert.deepEqual(cast.timeline?.players, []);
  while (cast.timeline?.seconds === null) await setTimeout(5);
  assert.deepEqual(cast.timeline?.players, players);
  assert.deepEqual(
    cast.timeline?.moments.map(({ kind }) => kind),
    ["goal"],
  );
  const [first] = cast.timeline?.highlights ?? [];
  assert.equal(first?.seconds, 30);
  await cast.goToMoment({ id: first?.id ?? -1 });
  assert.deepEqual(sent, [{ Command: "SeekReplay", Data: { Frame: 750 } }]);
  await rm(path);
});

test("opens a replay by name, or by path outside of the game's folder", async () => {
  const other = await mkdtemp(join(tmpdir(), "cast-other-"));
  after(() => rm(other, { recursive: true }));
  await writeFile(join(folder, "final.replay"), replayBytes({ title: "Final" }));
  await writeFile(join(other, "away.replay"), replayBytes({}));
  const { cast, sent } = start({ replayFolder: other });
  const choices = await cast.listReplays();
  assert.deepEqual(choices.map(({ name }) => name).sort(), ["Final", "away"]);
  for (const { file } of choices.sort((a, b) => a.name.localeCompare(b.name))) {
    await cast.loadReplay({ file });
  }
  assert.deepEqual(sent, [
    { Command: "LoadReplay", Data: { Path: join(other, "away.replay") } },
    { Command: "LoadReplay", Data: { FileName: "final" } },
  ]);
});

test("opens the replays of the PC where the game runs, not those of this one", async () => {
  await writeFile(join(folder, "here.replay"), replayBytes({ title: "Here" }));
  const goals = [{ frame: 600, player: "Brioche", team: 0 }];
  const files: Record<string, Buffer> = {
    there: replayBytes({ title: "There", score: [1, 0], goals }),
    broken: Buffer.from("not a replay"),
  };
  const asked: string[] = [];
  const { cast, sent, show } = start(
    { replayFolder: folder },
    {
      list: async (source) => {
        assert.equal(source, "pc-1");
        return Object.keys(files).map((name) => ({ name, savedAt: 1000 }));
      },
      header: async (name) => {
        asked.push(name);
        const file = files[name.toLowerCase()];
        if (!file) throw new Error("there is no such replay");
        return file.toString("base64");
      },
    },
    "pc-1",
  );
  show(null);
  const choices = await cast.listReplays();
  assert.deepEqual(
    choices.map(({ file, name, score }) => [file, name, score]),
    [
      ["there", "There", [1, 0]],
      ["broken", "broken", null],
    ],
  );
  await cast.listReplays();
  assert.deepEqual(asked, ["there", "broken", "broken"], "a header is kept once received");
  await cast.loadReplay({ file: "there" });
  await assert.rejects(cast.loadReplay({ file: join(folder, "here.replay") }), /another PC/);
  assert.deepEqual(sent, [{ Command: "LoadReplay", Data: { FileName: "there" } }]);

  show(replay(5, "There"));
  while (cast.timeline?.seconds === null) await setTimeout(5);
  assert.deepEqual([cast.timeline?.title, cast.timeline?.moments.length], ["There", 1]);
  // The goals are then added as they are seen.
  show(replay(5, "gone"));
  await setImmediate();
  assert.deepEqual(cast.timeline?.moments, []);
});

/** What BakingCore gives when the game opens the replay again after a move. */
const reopened = (key: string, changes: Partial<Match> = {}) =>
  match({ key, perspective: "unknown", replayPosition: { seconds: 25, frame: 750 }, ...changes });

test("moving in a replay does not close it, even if the game opens it again", async () => {
  const { cast, sent, show } = start();
  show(replay(20));
  cast.addMark();
  await cast.skip({ seconds: 5 });
  // First without a word on the replay, then with its position.
  show(null);
  show(reopened("b", { replayPosition: null }));
  assert.equal(cast.state.replay, false);
  show(reopened("b"));
  assert.equal(cast.state.replay, true);
  assert.equal(cast.timeline?.title, "unknown");
  assert.deepEqual(cast.timeline?.moments.map(({ kind }) => kind), ["mark"]);
  // Again, this time from one state to the next.
  show(reopened("c"));
  await cast.skip({ seconds: 5 });
  assert.equal(sent.length, 2);
  assert.equal(cast.timeline?.moments.length, 1);
  // The game may also give its name again.
  show({ ...replay(30), key: "d" });
  assert.equal(cast.timeline?.moments.length, 1);
  show({ ...replay(0, "other"), key: "e" });
  assert.deepEqual(cast.timeline?.moments, []);
});

test("a match after a replay is not a replay", async (context) => {
  context.mock.timers.enable({ apis: ["Date"] });
  const { cast, show } = start();
  show(replay(20));
  show(match({ key: "b" }));
  assert.equal(cast.state.replay, false);
  show(reopened("c", { perspective: "player" }));
  assert.equal(cast.state.replay, false);
  // The replay of a goal, much later.
  context.mock.timers.tick(20_000);
  show(reopened("b", { perspective: "spectator" }));
  assert.equal(cast.state.replay, false);
});

test("a replay opened before the connection is still one", () => {
  const { cast, show } = start();
  const late = { joinedInProgress: true, replayPosition: { seconds: 8, frame: 240 } };
  show(match({ ...late, perspective: "unknown" }));
  assert.equal(cast.state.replay, true);
  show(match({ ...late, perspective: "player" }));
  assert.equal(cast.state.replay, false);
});
