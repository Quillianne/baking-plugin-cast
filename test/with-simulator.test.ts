/** The whole plugin, run by the real app against a simulated match. */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Baking, type Match } from "@bakingcore/sdk";
import type { CastState, ReplayChoice, Timeline } from "../src/contract.ts";
import { gameFolders } from "../src/replay-folder.ts";
import { replayBytes } from "./replay-bytes.ts";

const program = process.env.BAKING;
const options = { skip: program ? false : "set BAKING to the path of `baking`", timeout: 30_000 };
const plugin = fileURLToPath(new URL("..", import.meta.url));

/** Starts the app and connects in place of the panel. */
async function start(context: TestContext, scenario: string, port: number) {
  const home = await mkdtemp(join(tmpdir(), "cast-home-"));
  const [demos] = gameFolders(home, undefined);
  assert.ok(program && demos);
  await mkdir(demos, { recursive: true });
  // The simulator gives this name to the replay that it opens on request.
  const goals = [{ frame: 1500, player: "Brioche", team: 0 }];
  await writeFile(join(demos, "Simulated match 2.replay"), replayBytes({ title: "Final", goals }));

  const app = spawn(program, ["dev", plugin, "--scenario", scenario, "--port", String(port)], {
    env: { ...process.env, HOME: home, USERPROFILE: home, OneDrive: "" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  context.after(async () => {
    if (app.exitCode === null) {
      app.kill("SIGINT");
      await once(app, "exit");
    }
    await rm(home, { recursive: true });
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
  const press = (shortcut: string) => app.stdin.write(`quillianne.cast/${shortcut}\n`);
  return { baking, press };
}

function ask(baking: Baking, name: string, input?: unknown): Promise<unknown> {
  return baking.call(`baking.cast@1/${name}`, input);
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
  until<CastState>((listener) => baking.watch("baking.cast@1/state", listener), suits);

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
  await ask(baking, "setHud", { visible: false });
  await inState(baking, (state) => state.hud === false);
  await assert.rejects(ask(baking, "setSpeed", { speed: 2 }), /no replay is open/);

  const [choice] = (await ask(baking, "listReplays")) as ReplayChoice[];
  assert.equal(choice?.name, "Final");
  await ask(baking, "loadReplay", { file: choice.file });
  const timeline = await until<Timeline | null>(
    (listener) => baking.watch("baking.cast@1/timeline", listener),
    (timeline) => timeline?.moments.length === 1,
  );
  assert.equal(timeline?.title, "Final");
  await ask(baking, "setSpeed", { speed: 0 });
  await ask(baking, "goToMoment", { id: timeline.moments[0]?.id });
  // Five seconds before the goal.
  await inMatch(baking, (match) => Math.abs((match.replayPosition?.seconds ?? 0) - 45) < 0.5);
});

test("shortcuts work without the panel", options, async (context) => {
  const { baking, press } = await start(context, "spectator", 4813);
  await inState(baking, (state) => state.camera);
  press("nextPlayer");
  await inMatch(baking, (match) => match.target?.shortcut === 1);
  press("pause");
  await inMatch(baking, (match) => match.paused);
  press("pause");
  await inMatch(baking, (match) => !match.paused);
  // Refused, since this is not a replay, and the plugin goes on.
  press("mark");
  press("hud");
  await inState(baking, (state) => state.hud === false);
});

test("a player is refused the camera", options, async (context) => {
  const { baking } = await start(context, "player", 4812);
  await inMatch(baking, (match) => match.perspective === "player");
  await inState(baking, (state) => state.match && !state.camera);
  await assert.rejects(ask(baking, "followBall"), /only moves for a spectator/);
});
