import assert from "node:assert/strict";
import { test } from "node:test";
import { teamColors } from "../src/panel/teams.ts";

test("gives the teams colours that can be read", () => {
  assert.deepEqual(teamColors("#1873FF"), { ground: "var(--blue)", text: "var(--paper)" });
  assert.deepEqual(teamColors("#C26418"), { ground: "var(--orange)", text: "var(--ink)" });
  assert.equal(teamColors("#ffe600").text, "var(--ink)");
  assert.equal(teamColors("#2a0a5e").text, "var(--paper)");
});
