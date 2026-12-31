import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameState, Match } from "@bakingcore/sdk";
import { placeOf } from "../src/panel/place.ts";

const players = [
  { shortcut: 1, name: "Croissant" },
  { shortcut: 5, name: "Pretzel" },
];
const inMatch = (match: Partial<Match>) =>
  ({
    connection: "connected",
    match: { players, localPlayer: null, target: null, savedReplay: null, phase: "playing", ...match },
  }) as GameState;

test("a PC without a match says why", () => {
  assert.equal(placeOf(undefined, false, false).kind, "noGame");
  assert.equal(placeOf({ connection: "searching", match: null }, false, false).kind, "noGame");
  assert.equal(placeOf({ connection: "connected", match: null }, false, false).kind, "noMatch");
});

test("a player is named, whatever their camera is on", () => {
  const target = { shortcut: 5, name: "Pretzel", team: 1 };
  const place = placeOf(inMatch({ perspective: "player", localPlayer: 1, target }), false, false);
  assert.deepEqual([place.kind, place.who, place.ball], ["player", "Croissant", false]);
});

test("a spectator is on a player or on the ball", () => {
  const target = { shortcut: 5, name: "Pretzel", team: 1 };
  const onPlayer = placeOf(inMatch({ perspective: "spectator", target }), false, false);
  assert.deepEqual([onPlayer.kind, onPlayer.who, onPlayer.ball], ["spectator", "Pretzel", false]);
  const onBall = placeOf(inMatch({ perspective: "spectator" }), false, false);
  assert.deepEqual([onBall.who, onBall.ball], [null, true]);
});

test("a replay stays one when the game no longer says so", () => {
  const match = inMatch({ perspective: "spectator", phase: "ended" });
  const place = placeOf(match, true, true);
  assert.deepEqual([place.kind, place.paused, place.ended, place.ball], ["replay", true, false, false]);
  assert.equal(placeOf(match, false, false).ended, true);
});
