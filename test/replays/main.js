// Stands in for the Replays plugin, with one replay that has a goal.
import { connect } from "@bakingcore/sdk";

const baking = await connect();
const event = { id: 0, kind: "goal", seconds: 50, player: "Brioche", team: 0, other: null, epic: false, spot: null };
const answer = (value) => ({ value, problem: null });
baking.handle("baking.replays@1/list", () =>
  answer([{ name: "final", title: "Final", savedAt: 0, map: null, score: [1, 0] }]),
);
baking.handle("baking.replays@1/read", () =>
  answer({ title: "Final", seconds: 300, framesPerSecond: 30, events: [event] }),
);
baking.handle("baking.replays@1/open", async ({ name }) => {
  await baking.game.send({ Command: "LoadReplay", Data: { FileName: name } });
  return { opened: true, playing: false, problem: null };
});
baking.handle("baking.replays@1/go", ({ seconds }) =>
  baking.game.send({ Command: "SeekReplay", Data: { Frame: seconds * 30 } }),
);
baking.handle("baking.replays@1/startsOnMe", () => answer(false));
await baking.ready();
