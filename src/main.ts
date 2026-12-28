import { connect } from "@bakingcore/sdk";
import { Cast } from "./cast.ts";
import { CONTRACT, type Settings } from "./contract.ts";

/** Enough to know where a replay is. The panel follows the match by itself. */
const STATES_PER_SECOND = 10;

const baking = await connect();

function report(error: Error): void {
  baking.log.error(error.message);
}

const cast = new Cast(
  {
    send: (command) => baking.game.send(command),
    changed: (what) => {
      baking.publish(`${CONTRACT}/${what}`, cast[what]).catch(report);
      if (what === "settings") {
        baking.storage.set("settings", cast.settings).catch(report);
      }
    },
    warn: (message) => baking.log.warn(message),
  },
  (await baking.storage.get<Partial<Settings>>("settings")) ?? {},
);

const functions = [
  "followBall",
  "followPlayer",
  "setView",
  "setPaused",
  "setHud",
  "listReplays",
  "loadReplay",
  "seek",
  "skip",
  "setSpeed",
  "goToMoment",
  "addMark",
  "removeMark",
  "configure",
] as const;
for (const name of functions) {
  baking.handle(`${CONTRACT}/${name}`, (input) => cast[name](input as never));
}

// Here and not in the panel, which may be closed or open several times.
for (const [name, action] of Object.entries(cast.shortcuts)) {
  baking.shortcuts.onPress(name, async () => {
    try {
      await action();
    } catch (error) {
      // Nothing is on screen to say why, and this is not a fault.
      baking.log.info(`${name}: ${error instanceof Error ? error.message : error}`);
    }
  });
}

for (const what of ["state", "timeline", "settings"] as const) {
  await baking.publish(`${CONTRACT}/${what}`, cast[what]);
}
baking.game.onState((state) => cast.update(state), { maxRate: STATES_PER_SECOND });
baking.game.onEvent((event) => cast.event(event));
await baking.ready();
