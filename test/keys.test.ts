import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { Command, Match } from "@bakingcore/sdk";
import { Cast } from "../src/cast.ts";
import { CastKeys } from "../src/keys.ts";

function match(changes: Partial<Match> = {}): Match {
  const player = (shortcut: number, team: number, name: string) => ({ shortcut, team, name });
  return {
    key: "a",
    perspective: "spectator",
    paused: false,
    joinedInProgress: false,
    savedReplay: null,
    replayPosition: null,
    target: null,
    teams: [{ number: 0, primaryColor: "#1873ff" }, { number: 1, primaryColor: "#c26418" }],
    // The game gives them in any order.
    players: [player(6, 1, "Pretzel"), player(2, 0, "Baguette"), player(1, 0, "Brioche")],
    ...changes,
  } as Match;
}

function start() {
  const sent: Command[] = [];
  const cast = new Cast({
    send: async (command) => void sent.push(command),
    changed: () => {},
    warn: (message) => assert.fail(message),
    read: async () => ({ value: null, problem: "offline" }),
    go: async () => {},
    startsOnMe: async () => ({ value: null, problem: "offline" }),
  });
  let now = 0;
  const keys = new CastKeys(() => cast, () => now);
  const show = (open: Match | null) => cast.update({ connection: "connected", match: open });
  const wait = (ms: number) => {
    now += ms;
  };
  return { keys, sent, show, wait };
}

test("a key follows a place, whoever has it", async () => {
  const { keys, sent, show } = start();
  assert.equal(keys.looks().blue1?.disabled, true);
  await assert.rejects(keys.press("blue1"), /nobody/);
  show(match({ target: { shortcut: 2, name: "Baguette", team: 0 } }));
  const { blue1, blue2, blue3, orange1 } = keys.looks();
  assert.deepEqual([blue1?.title, blue1?.lit, blue1?.disabled], ["Brioche", false, false]);
  assert.deepEqual([blue2?.title, blue2?.lit, blue2?.color], ["Baguette", true, "#1873ff"]);
  assert.equal(blue3, null);
  assert.equal(orange1?.title, "Pretzel");
  await keys.press("orange1");
  assert.deepEqual(sent, [{ Command: "ChangePOV", Data: { Focus: "6" } }]);
});

test("a player sees the names, but cannot move the camera", async () => {
  const { keys, show } = start();
  show(match({ perspective: "player", target: { shortcut: 1, name: "Brioche", team: 0 } }));
  const { blue1 } = keys.looks();
  assert.deepEqual([blue1?.title, blue1?.lit, blue1?.disabled], ["Brioche", false, true]);
  await assert.rejects(keys.press("blue1"), /spectator/);
});

test("the director is lit until a player or the ball is followed", async () => {
  const { keys, sent, show } = start();
  await assert.rejects(keys.press("director"), /no match/);
  show(match({ perspective: "player" }));
  assert.equal(keys.looks().director?.disabled, true);
  show(match());
  await keys.press("director");
  assert.deepEqual(sent, [{ Command: "ChangePOV", Data: { Perspective: "Camera_Director" } }]);
  assert.equal(keys.looks().director?.lit, true);
  await keys.press("blue1");
  assert.equal(keys.looks().director?.lit, false);
  await keys.press("director");
  await keys.press("ball");
  assert.equal(keys.looks().director?.lit, false);
});

test("one key pauses and resumes, also a replay whose pause was not announced", async () => {
  const { keys, sent, show, wait } = start();
  show(match());
  await keys.press("pause");
  show(match({ paused: true }));
  assert.equal(keys.looks().pause?.lit, true);
  await keys.press("pause");
  show(match({ key: "b", savedReplay: { fileName: "x", date: "" }, replayPosition: { frame: 30, seconds: 1 } }));
  assert.equal(keys.looks().pause?.lit, undefined);
  wait(1500);
  assert.equal(keys.looks().pause?.lit, true);
  await keys.press("pause");
  const paused = sent.map(({ Data }) => (Data as { bPaused: boolean }).bPaused);
  assert.deepEqual(paused, [true, false, false]);
});

test("the HUD and the speed show the last request", async () => {
  const { keys, show } = start();
  show(match({ savedReplay: { fileName: "x", date: "" }, replayPosition: { frame: 30, seconds: 1 } }));
  await keys.press("hud");
  assert.deepEqual(keys.looks().hud?.title, { en: "Show", fr: "Afficher" });
  await keys.press("faster");
  assert.equal(keys.looks().faster?.subtitle, "× 2");
  await keys.press("faster");
  assert.equal(keys.looks().faster?.disabled, true);
});

test("each key of baking.json has a look", async () => {
  const manifest = JSON.parse(await readFile(new URL("../baking.json", import.meta.url), "utf8"));
  const declared = manifest.extends.flatMap(({ entry }: { entry: { keys?: { id: string }[] } }) =>
    (entry.keys ?? []).map(({ id }) => id),
  );
  assert.deepEqual(declared.sort(), Object.keys(start().keys.looks()).sort());
});
