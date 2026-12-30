import assert from "node:assert/strict";
import { test } from "node:test";
import { Stillness } from "../src/panel/still.ts";

test("a replay that stands still is paused, whatever the game said", () => {
  const still = new Stillness();
  still.see(10, 0);
  still.see(11, 100);
  assert.equal(still.isPaused(false, 200), false);
  still.see(11, 1100);
  assert.equal(still.isPaused(false, 1100), true);
  still.see(12, 1200);
  assert.equal(still.isPaused(false, 1250), true, "one move does not end the pause");
  for (const [position, now] of [[40, 5000], [null, 5100], [0, 5200], [40, 5300]] as const) {
    still.see(position, now);
    if (position !== null) assert.equal(still.isPaused(false, now), true, "the game opened the replay again");
  }
  still.see(41, 5400);
  assert.equal(still.isPaused(true, 5450), false, "it goes on, so the pause is over");
  assert.equal(still.isPaused(true, 5900), true);
});

test("without a replay, the game is believed", () => {
  const still = new Stillness();
  still.see(null, 0);
  assert.equal(still.isPaused(false, 5000), false);
  assert.equal(still.isPaused(true, 0), true);
});
