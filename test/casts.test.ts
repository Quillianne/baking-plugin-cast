import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import type { Match } from "@bakingcore/sdk";
import { Casts } from "../src/casts.ts";
import type { Settings } from "../src/contract.ts";
import { CastKeys } from "../src/keys.ts";

const match = (key: string) =>
  ({
    key,
    perspective: "spectator",
    joinedInProgress: false,
    savedReplay: null,
    replayPosition: null,
    paused: false,
    players: [],
  }) as unknown as Match;

function sources(active: string, ids = ["local", "pc-1", "pc-2"]) {
  return ids.map((id) => ({ id, name: id === "local" ? "" : id.toUpperCase(), active: id === active }));
}

function start(settings: Partial<Settings> = {}, chosen: string | null = null) {
  const sent: string[] = [];
  const changes: string[] = [];
  const casts = new Casts(
    {
      send: async ({ Command }, source) => void sent.push(`${source} ${Command}`),
      changed: (what) => changes.push(what),
      warn: (message) => assert.fail(message),
      read: async () => ({ value: null, problem: "offline" }),
      go: async () => {},
      startsOnMe: async () => ({ value: null, problem: "offline" }),
    },
    settings,
    chosen,
  );
  const open = (source: string, key = source) =>
    casts.update({ connection: "connected", match: match(key) }, source);
  return { casts, sent, changes, open };
}

test("the main match is only a start: commands never follow it afterwards", async () => {
  const { casts, sent, open } = start();
  casts.follow(sources("pc-1"));
  open("local");
  open("pc-1");
  await casts.controlled.setPaused({ paused: true });
  casts.follow(sources("local"));
  await casts.controlled.setPaused({ paused: false });
  assert.deepEqual(sent, ["pc-1 SetMatchPaused", "pc-1 SetMatchPaused"]);
});

test("the user chooses the PC, and it is found again the next time", async () => {
  const { casts, sent } = start({}, "pc-2");
  casts.follow(sources("local"));
  assert.equal(casts.target.source, "pc-2");
  casts.follow(sources("local", ["local"]));
  assert.equal(casts.target.source, "local");
  casts.follow(sources("local"));
  assert.equal(casts.target.source, "pc-2", "even if its PC comes later");
  casts.setTarget({ source: "local" });
  await casts.controlled.setHud({ visible: false });
  assert.deepEqual(sent, ["local SetHUDVisibility"]);
  assert.throws(() => casts.setTarget({ source: "pc-3" }), /not linked/);
});

test("a PC that is unlinked gives way to this one", () => {
  const { casts } = start({}, "pc-1");
  casts.follow(sources("local"));
  casts.follow(sources("local", ["local", "pc-2"]));
  assert.deepEqual(casts.target, {
    source: "local",
    pcs: [
      { source: "local", name: "" },
      { source: "pc-2", name: "PC-2" },
    ],
  });
});

test("each PC keeps its own state, and only the controlled one is published", async () => {
  const { casts, changes, open } = start();
  casts.follow(sources("local"));
  open("local");
  await casts.controlled.setHud({ visible: false });
  changes.length = 0;
  open("pc-1");
  assert.deepEqual(changes, []);
  casts.setTarget({ source: "pc-1" });
  assert.deepEqual(changes, ["target", "state", "timeline"]);
  assert.equal(casts.controlled.state.hud, null);
  casts.setTarget({ source: "local" });
  assert.equal(casts.controlled.state.hud, false);
});

test("the bar of the Analysis page acts on the PC that it shows, and leaves the choice alone", async () => {
  const { casts, sent, open } = start({}, "local");
  casts.follow(sources("local"));
  open("local");
  open("pc-1");
  const keys = new CastKeys(() => casts.on("pc-1"));
  await keys.press("pause");
  await keys.press("ball");
  assert.deepEqual(sent, ["pc-1 SetMatchPaused", "pc-1 ChangePOV"]);
  assert.equal(casts.target.source, "local");
  casts.follow(sources("local", ["local"]));
  await assert.rejects(keys.press("pause"), /not linked/);
});

test("the HUD hides by itself only on the controlled PC", async () => {
  const { casts, sent, open } = start({ hideHud: true });
  casts.follow(sources("local"));
  open("pc-1");
  open("local");
  await setImmediate();
  assert.deepEqual(sent, ["local SetHUDVisibility"]);
  casts.setTarget({ source: "pc-1" });
  await setImmediate();
  assert.deepEqual(sent, ["local SetHUDVisibility", "pc-1 SetHUDVisibility"]);
});

test("the settings are the same for every PC", () => {
  const { casts, changes, open } = start();
  casts.follow(sources("local"));
  open("pc-1");
  changes.length = 0;
  casts.configure({ leadSeconds: 9 });
  assert.deepEqual(changes, ["settings"]);
  casts.setTarget({ source: "pc-1" });
  assert.equal(casts.controlled.settings.leadSeconds, 9);
});
