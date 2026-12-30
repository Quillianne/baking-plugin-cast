import { connect } from "@bakingcore/sdk";
import { Casts } from "./casts.ts";
import { CONTRACT, type Bars, type Inputs, type Settings } from "./contract.ts";
import { CastKeys } from "./keys.ts";
import { REPLAYS } from "./replays.ts";
import { SteadyBar } from "./steady.ts";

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
    startsOnMe: (source) => baking.call(`${REPLAYS}/startsOnMe`, { source }),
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

/** A replay that stands still is noticed for each game apart. */
const keysOf = new Map<string, CastKeys>();
function keysOn(source: string): CastKeys {
  let found = keysOf.get(source);
  if (!found) {
    found = new CastKeys(() => casts.on(source));
    keysOf.set(source, found);
  }
  return found;
}
const steady = new Map<string, SteadyBar>();
let shownBars = "";
function publishBars(): void {
  const bars: Bars = {};
  for (const { source } of casts.target.pcs) {
    const { state, match } = casts.on(source);
    let bar = steady.get(source);
    if (!bar) steady.set(source, (bar = new SteadyBar()));
    bars[source] = bar.see({ replay: state.replay, keys: keysOn(source).looks() }, match, Date.now());
  }
  const text = JSON.stringify(bars);
  if (text === shownBars) return;
  shownBars = text;
  baking.publish(`${CONTRACT}/bars`, bars).catch(report);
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

baking.handle<{ key: string; source?: string }>(`${CONTRACT}/pressKey`, ({ key, source }) =>
  (source === undefined ? keys : keysOn(source)).press(key),
);

for (const what of ["state", "timeline", "settings", "target"] as const) {
  await baking.publish(`${CONTRACT}/${what}`, values[what]());
}
baking.game.onSources((sources) => casts.follow(sources));
baking.game.onState((state, source) => casts.update(state, source), {
  source: "all",
  maxRate: STATES_PER_SECOND,
});
baking.game.onEvent((event, source) => casts.event(event, source), { source: "all" });
baking.watch<{ source: string }>(`${REPLAYS}/shown`, ({ source }) => casts.show(source));
const startedAt = Date.now();
baking.watch<{ source: string; at: number } | null>(`${REPLAYS}/cameraPut`, (put) => {
  // The last one may be from before this plugin started.
  if (put && put.at >= startedAt) casts.cameraPut(put.source);
});
// Also sees that a replay is paused, which the game does not always say.
setInterval(() => {
  casts.tick();
  publishKeys();
  publishBars();
}, 1000 / STATES_PER_SECOND);
publishKeys();
publishBars();
await baking.ready();
