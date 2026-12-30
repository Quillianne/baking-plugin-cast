import { connect } from "@bakingcore/sdk";
import { Casts } from "./casts.ts";
import { CONTRACT, type Inputs, type Settings } from "./contract.ts";
import { CastKeys } from "./keys.ts";
import { REPLAYS } from "./replays.ts";

/** Enough to know where a replay is. The panel follows its match by itself. */
const STATES_PER_SECOND = 10;

const baking = await connect();

function report(error: Error): void {
  baking.log.error(error.message);
}

const values = {
  state: () => casts.controlled.state,
  timeline: () => casts.controlled.timeline,
  settings: () => casts.settings,
  target: () => casts.target,
};

const casts = new Casts(
  {
    send: (command, source) => baking.game.send(command, source),
    changed: (what) => {
      baking.publish(`${CONTRACT}/${what}`, values[what]()).catch(report);
      if (what === "settings") {
        baking.storage.set("settings", casts.settings).catch(report);
      }
    },
    warn: (message) => baking.log.warn(message),
    read: (name, source) => baking.call(`${REPLAYS}/read`, { source, name }, { timeoutMs: 40_000 }),
    go: (to, source) => baking.call(`${REPLAYS}/go`, { source, ...to }),
  },
  (await baking.storage.get<Partial<Settings>>("settings")) ?? {},
  await baking.storage.get<string>("target"),
);

const keys = new CastKeys(() => casts.controlled);
let shownKeys = "";
function publishKeys(): void {
  const looks = keys.looks();
  const text = JSON.stringify(looks);
  if (text === shownKeys) return;
  shownKeys = text;
  baking.publish(`${CONTRACT}/keys`, looks).catch(report);
}

const functions = [
  "followBall",
  "followPlayer",
  "setView",
  "setPaused",
  "setHud",
  "seek",
  "skip",
  "setSpeed",
  "goToMoment",
  "addMark",
  "removeMark",
] as const;
for (const name of functions) {
  baking.handle(`${CONTRACT}/${name}`, (input) => casts.controlled[name](input as never));
}
baking.handle<Inputs["configure"]>(`${CONTRACT}/configure`, (changes) => casts.configure(changes));
baking.handle<Inputs["setTarget"]>(`${CONTRACT}/setTarget`, (input) => {
  casts.setTarget(input);
  baking.storage.set("target", input.source).catch(report);
});

baking.handle<{ key: string }>(`${CONTRACT}/pressKey`, ({ key }) => keys.press(key));

for (const what of ["state", "timeline", "settings", "target"] as const) {
  await baking.publish(`${CONTRACT}/${what}`, values[what]());
}
baking.game.onSources((sources) => casts.follow(sources));
baking.game.onState((state, source) => casts.update(state, source), {
  source: "all",
  maxRate: STATES_PER_SECOND,
});
baking.game.onEvent((event, source) => casts.event(event, source), { source: "all" });
// Also sees that a replay is paused, which the game does not always say.
setInterval(publishKeys, 1000 / STATES_PER_SECOND);
publishKeys();
await baking.ready();
