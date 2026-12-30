import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import type { Command, GameEvent, Match } from "@bakingcore/sdk";
import { clockAt } from "../src/clock.ts";
import { Cast } from "../src/cast.ts";
import type { Settings } from "../src/contract.ts";
import type { Answer, ReplayAnalysis } from "../src/replays.ts";

type Read = (name: string) => Promise<Answer<ReplayAnalysis>>;
const nowhere: Read = async () => Promise.reject(new Error("there is no such replay"));

function match(changes: Partial<Match> = {}): Match {
  const player = (shortcut: number, team: number) => ({ shortcut, team, name: `P${shortcut}` });
  return {
    target: null,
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

function start(settings: Partial<Settings> = {}, read: Read = nowhere) {
  const sent: Command[] = [];
  const changes: string[] = [];
  const gone: unknown[] = [];
  const broken = { yes: false };
  const starts: { onMe: Answer<boolean | null> } = { onMe: { value: false, problem: null } };
  const cast = new Cast(
    {
      send: async (command) => void sent.push(command),
      changed: (what) => changes.push(what),
      warn: (message) => assert.match(message, /no such replay/),
      read,
      go: async (to) => {
        if (broken.yes) throw new Error("no such replay any more");
        gone.push(to);
      },
      startsOnMe: async () => starts.onMe,
    },
    settings,
  );
  const show = (open: Match | null) =>
    cast.update({ connection: "connected", match: open });
  return { cast, sent, changes, gone, broken, starts, show };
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

const moment = { id: 0, player: "Brioche", team: 0, other: null, epic: false };
const final: ReplayAnalysis = {
  title: "Final",
  seconds: 300,
  framesPerSecond: 30,
  events: [
    { ...moment, kind: "save", seconds: 30, other: "Bagel", epic: true },
    { ...moment, id: 1, kind: "goal", seconds: 50 },
  ],
};

test("takes the moments and the length from the Replays plugin", async () => {
  const { cast, sent, gone, broken, show } = start({}, async (name) => {
    assert.equal(name, "final");
    return { value: final, problem: null };
  });
  show(replay(0, "final"));
  cast.addMark();
  await setImmediate();
  const { title, seconds, moments } = cast.timeline ?? assert.fail();
  assert.deepEqual([title, seconds], ["Final", 300]);
  assert.deepEqual(
    moments.map(({ kind, other, epic }) => [kind, other, epic]),
    [
      ["mark", null, false],
      ["save", "Bagel", true],
      ["goal", null, false],
    ],
  );
  show(replay(50, "final"));
  cast.event(goal("Brioche"));
  assert.equal(cast.timeline?.moments.length, 3);
  // Replays goes there, since it also takes the camera to the scorer.
  await cast.goToMoment({ id: moments[2]?.id ?? -1 });
  assert.deepEqual([sent, gone], [[], [{ seconds: 45, player: "Brioche", team: 0 }]]);
  broken.yes = true;
  await cast.goToMoment({ id: moments[2]?.id ?? -1 });
  assert.deepEqual(sent, [{ Command: "SeekReplay", Data: { Frame: 1350 } }]);
});

test("writes the times on the clock of the match", async () => {
  const value: ReplayAnalysis = { ...final, clock: [[0, 300, false], [49, 251, false], [290, 0, true], [294, 1, true]] };
  const { cast, show } = start({}, async () => ({ value, problem: null }));
  show(replay(0, "final"));
  assert.equal(clockAt(cast.timeline, 50), "0:50");
  await setImmediate();
  assert.deepEqual([0, 50, 292, 295].map((seconds) => clockAt(cast.timeline, seconds)), ["5:00", "4:11", "+0:00", "+0:01"]);
});

test("goes to an attack once, from where it began", async () => {
  const value: ReplayAnalysis = {
    ...final,
    events: [
      { ...moment, id: 0, kind: "crossbar", player: "Éclair", seconds: 48 },
      { ...moment, id: 1, kind: "goal", seconds: 50 },
    ],
    moments: [{ start: 48, main: 1, events: [0, 1] }],
  };
  const { cast, gone, show } = start({}, async () => ({ value, problem: null }));
  show(replay(0, "final"));
  await setImmediate();
  const [goal, ...others] = cast.timeline?.moments ?? [];
  assert.deepEqual([goal?.kind, goal?.seconds, goal?.before, goal?.after, others], ["goal", 50, ["crossbar"], [], []]);
  await cast.goToMoment({ id: goal?.id ?? -1 });
  assert.deepEqual(gone, [{ seconds: 43, player: "Brioche", team: 0 }]);
});

test("asks again until the other PC accepts, and no longer than the replay", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let asked = 0;
  const { cast, show } = start({}, async () =>
    ++asked < 3 ? { value: null, problem: "refused" } : { value: final, problem: null },
  );
  const later = async () => {
    await setImmediate();
    context.mock.timers.tick(3000);
    await setImmediate();
  };
  show(replay(0, "final"));
  await later();
  assert.equal(cast.timeline?.seconds, null);
  await later();
  assert.equal(cast.timeline?.seconds, 300);
  await later();
  assert.equal(asked, 3);

  asked = 0;
  show(replay(0, "other"));
  show(null);
  await later();
  assert.equal(asked, 1);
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

/** Goes on with a time that the test controls. */
function started(context: TestContext) {
  context.mock.timers.enable({ apis: ["Date"] });
  const all = start();
  const wait = async (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
      context.mock.timers.tick(100);
      all.cast.tick();
      await setImmediate();
    }
  };
  const looked = () => all.sent.flatMap((one) => (one.Command === "ChangePOV" ? Object.values(one.Data) : []));
  return { ...all, wait, looked };
}
const watched = (open: Match, shortcut: number): Match =>
  ({ ...open, target: { shortcut, name: "", team: 0 } }) as Match;

test("a replay that opens starts with the director, once", async (context) => {
  const { cast, show, wait, looked } = started(context);
  show(null);
  show({ ...replay(0), players: [] });
  await wait(2000);
  assert.deepEqual(looked(), [], "the game is still opening it");
  show(replay(0));
  await wait(500);
  assert.deepEqual(looked(), ["Camera_Director"]);
  assert.equal(cast.state.view, "Camera_Director");
  show(watched(replay(1), 5));
  await wait(5000);
  assert.equal(looked().length, 1);
  // The game opens it again after a move.
  show(null);
  show(reopened("b", { replayPosition: null }));
  show(watched(reopened("b"), 1));
  await wait(3000);
  assert.equal(cast.state.view, "Camera_Director");
  assert.equal(looked().length, 1);
  show({ ...replay(0, "other"), key: "c" });
  assert.equal(cast.state.view, null);
  await wait(500);
  assert.equal(looked().length, 2);
});

test("the director leaves the camera to the user", async (context) => {
  const { cast, starts, show, wait, looked } = started(context);
  // Already there when the plugin starts.
  show(replay(0));
  await wait(1000);
  show(null);
  starts.onMe = { value: null, problem: null };
  show(replay(0, "mine"));
  await wait(1000);
  starts.onMe = { value: true, problem: null };
  await wait(1000);
  assert.equal(cast.state.view, "PlayerView");
  // Replays cannot tell.
  starts.onMe = { value: null, problem: "missing" };
  show(replay(0, "there"));
  await wait(1000);
  starts.onMe = { value: false, problem: null };
  await wait(1000);
  // The user chose first.
  show(replay(0, "chosen"));
  await cast.setView({ view: "Fly" });
  await wait(1000);
  assert.deepEqual(looked(), ["Fly"]);
  // Neither in the panel nor in the Analysis page.
  cast.controlled = false;
  show(replay(0, "elsewhere"));
  await wait(1000);
  assert.deepEqual(looked(), ["Fly"]);
  cast.shown = true;
  show(replay(0, "shown"));
  await wait(1000);
  assert.deepEqual(looked(), ["Fly", "Camera_Director"]);
  cast.cameraPut();
  assert.equal(cast.state.view, "PlayerView");
});

test("a player chosen while the game opens the replay again is not lost", async (context) => {
  const { cast, show, wait, looked } = started(context);
  show(replay(20));
  await wait(1000);
  show(null);
  assert.equal(cast.state.camera, true);
  await cast.followPlayer({ shortcut: 5 });
  assert.equal(cast.state.wanted, 5);
  show(reopened("b", { players: [] }));
  await wait(500);
  assert.deepEqual(looked(), []);
  show(watched(reopened("b"), 1));
  await wait(500);
  assert.deepEqual(looked(), ["5"]);
  // The game did not take it.
  show(watched(reopened("b"), 1));
  await wait(2000);
  assert.deepEqual(looked(), ["5", "5"]);
  show(watched(reopened("b"), 5));
  assert.equal(cast.state.wanted, null);
  show(watched(reopened("b"), 1));
  await wait(12_000);
  assert.equal(looked().length, 2, "the user went elsewhere");
  assert.equal(cast.state.view, "PlayerView");
});

test("a replay that is closed takes the camera with it", async (context) => {
  const { cast, show, wait } = started(context);
  show(replay(20));
  show(null);
  await wait(3000);
  assert.equal(cast.state.camera, false);
  await assert.rejects(cast.followPlayer({ shortcut: 5 }), /no match/);
});

test("gives up on a player whom the game never shows", async (context) => {
  const { cast, show, wait, looked } = started(context);
  show(match());
  await cast.followPlayer({ shortcut: 5 });
  for (let time = 0; time < 12_000; time += 500) {
    show(watched(match(), 1));
    await wait(500);
  }
  assert.deepEqual(looked(), ["5", "5", "5"]);
  assert.equal(cast.state.wanted, null);
});
