/** The whole plugin, run by the real app against a simulated match. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Baking, type Match } from "@bakingcore/sdk";
import type { CastState, Timeline } from "../src/contract.ts";

const program = process.env.BAKING;
const options = { skip: program ? false : "set BAKING to the path of `baking`", timeout: 30_000 };
const plugin = fileURLToPath(new URL("..", import.meta.url));
const replays = fileURLToPath(new URL("replays", import.meta.url));

/** Starts the app and connects in place of the panel. */
async function start(context: TestContext, scenario: string, port: number) {
  assert.ok(program);
  const app = spawn(program, ["dev", plugin, replays, "--scenario", scenario, "--port", String(port)], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  context.after(async () => {
    if (app.exitCode === null) {
      app.kill("SIGINT");
      await once(app, "exit");
    }
  });
  let output = "";
  let url: string | undefined;
  for await (const text of app.stdout.iterator({ destroyOnReturn: false })) {
    output += text;
    url = /Panel "Cast": (\S+)/.exec(output)?.[1];
    if (url) break;
  }
  assert.ok(url, output);
  app.stdout.resume();
  const { host, hash } = new URL(url);
  const baking = await Baking.open(`ws://${host}/api`, hash.replace("#token=", ""));
  return { baking };
}

function ask(baking: Baking, name: string, input?: unknown): Promise<unknown> {
  return baking.call(`baking.cast@2/${name}`, input);
}

/** Waits for a value that suits, among those received. */
function until<T>(follow: (listener: (value: T) => void) => () => void, suits: (value: T) => boolean) {
  return new Promise<T>((resolve) => {
    const stop = follow((value) => {
      if (suits(value)) {
        stop();
        resolve(value);
      }
    });
  });
}

const inMatch = (baking: Baking, suits: (match: Match) => boolean) =>
  until<Match | null>(
    (listener) => baking.game.onState(({ match }) => listener(match)),
    (match) => match !== null && suits(match),
  );
const inState = (baking: Baking, suits: (state: CastState) => boolean) =>
  until<CastState>((listener) => baking.watch("baking.cast@2/state", listener), suits);

test("a spectator moves the camera, pauses, then opens a replay", options, async (context) => {
  const { baking } = await start(context, "spectator", 4811);
  await inState(baking, (state) => state.camera);
  await ask(baking, "followPlayer", { shortcut: 6 });
  await inMatch(baking, (match) => match.target?.shortcut === 6);
  await ask(baking, "followBall");
  await inMatch(baking, (match) => match.target === null);
  await ask(baking, "setPaused", { paused: true });
  await inMatch(baking, (match) => match.paused);
  await ask(baking, "setPaused", { paused: false });
  await inMatch(baking, (match) => !match.paused);
  // As the bar of the Analysis page does.
  type Bars = Record<string, { keys: { pause: { lit?: boolean } } }>;
  const lit = (yes: boolean) =>
    until<Bars>(
      (listener) => baking.watch("baking.cast@2/bars", listener),
      (bars) => (bars.local?.keys.pause.lit ?? false) === yes,
    );
  await ask(baking, "pressKey", { key: "pause", source: "local" });
  await lit(true);
  await ask(baking, "pressKey", { key: "pause", source: "local" });
  await lit(false);
  await assert.rejects(ask(baking, "pressKey", { key: "pause", source: "gone" }), /not linked/);
  await ask(baking, "pressKey", { key: "director", source: "local" });
  await inState(baking, (state) => state.view === "Camera_Director");
  await ask(baking, "setHud", { visible: false });
  await inState(baking, (state) => state.hud === false);
  await assert.rejects(ask(baking, "setSpeed", { speed: 2 }), /no replay is open/);

  await baking.call("baking.replays@1/open", { name: "final" });
  const timeline = await until<Timeline | null>(
    (listener) => baking.watch("baking.cast@2/timeline", listener),
    (timeline) => timeline?.seconds === 300,
  );
  assert.equal(timeline?.title, "Final");
  await inState(baking, (state) => state.replay && state.view === "Camera_Director");
  await ask(baking, "setSpeed", { speed: 0 });
  await ask(baking, "goToMoment", { id: timeline.moments[0]?.id });
  // Five seconds before the goal.
  await inMatch(baking, (match) => Math.abs((match.replayPosition?.seconds ?? 0) - 45) < 0.5);
});

test("a player is refused the camera", options, async (context) => {
  const { baking } = await start(context, "player", 4812);
  await inMatch(baking, (match) => match.perspective === "player");
  await inState(baking, (state) => state.match && !state.camera);
  await assert.rejects(ask(baking, "followBall"), /only moves for a spectator/);
});
