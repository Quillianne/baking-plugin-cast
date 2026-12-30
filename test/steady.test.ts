import assert from "node:assert/strict";
import { test } from "node:test";
import type { Match, Player } from "@bakingcore/sdk";
import { Cast } from "../src/cast.ts";
import { CastKeys } from "../src/keys.ts";
import { SteadyBar } from "../src/steady.ts";

const player = (shortcut: number, team: number, name: string) => ({ shortcut, team, name }) as Player;
const PLAYERS = [player(1, 0, "Brioche"), player(5, 1, "Pretzel")];

function match(changes: Partial<Match> = {}): Match {
  return {
    key: "a", perspective: "spectator", paused: false, joinedInProgress: false,
    savedReplay: { fileName: "final", date: "" }, replayPosition: { frame: 30, seconds: 1 },
    target: null, teams: [], players: PLAYERS, ...changes,
  } as Match;
}

function start() {
  const cast = new Cast({
    send: async () => {},
    changed: () => {},
    warn: () => {},
    read: async () => ({ value: null, problem: "offline" as const }),
    go: async () => {},
    startsOnMe: async () => ({ value: null, problem: "offline" as const }),
  });
  let now = 0;
  const keys = new CastKeys(() => cast, () => now);
  const steady = new SteadyBar();
  return (open: Match | null, ms = 100) => {
    now += ms;
    cast.update({ connection: "connected", match: open });
    const bar = steady.see({ replay: cast.state.replay, keys: keys.looks() }, cast.match, now);
    // What decides which keys the bar shows, and how wide they are.
    return JSON.stringify([bar.replay, Object.entries(bar.keys).map(([key, look]) => [key, look?.title, look?.disabled])]);
  };
}

test("the bar stays in place while the game opens the replay again after a move", () => {
  const see = start();
  const before = see(match());
  const again = { key: "b", perspective: "unknown", savedReplay: null } as const;
  assert.equal(see(null), before);
  assert.equal(see(match({ ...again, replayPosition: null, players: [] })), before);
  assert.equal(see(match({ ...again, players: [] })), before);
  assert.equal(see(match({ ...again, players: [player(1, 0, ""), player(5, 1, "")] })), before);
  assert.equal(see(match({ ...again, players: PLAYERS.slice(0, 1) })), before);
  assert.equal(see(match(again)), before);
});

test("a replay that is closed leaves the bar, and another one takes its place", () => {
  const see = start();
  const before = see(match());
  assert.equal(see(null), before);
  assert.notEqual(see(null, 3000), before);
  const other = see(match({ key: "c", players: [player(1, 0, "Bagel"), player(5, 1, "Donut")] }));
  assert.match(other, /Bagel/);
});

test("the bar of a match follows it at once", () => {
  const see = start();
  const live = match({ savedReplay: null, replayPosition: null });
  const before = see(live);
  assert.notEqual(see({ ...live, players: PLAYERS.slice(0, 1) }), before);
});
