# Cast

A [BakingCore](https://github.com/Quillianne/BakingCore) plugin for those who
comment or produce Rocket League matches. One panel drives the camera, the pause,
the HUD and the replays, through the game's official
[Stats API](https://www.rocketleague.com/en/developer/stats-api).

![The panel while watching a replay](docs/panel.png)

| | Player | Spectator | Saved replay |
| --- | --- | --- | --- |
| Pause, HUD, open a replay | yes | yes | yes |
| Follow the ball or a player, change the view | | yes | yes |
| Move through time, change the speed, go to a goal | | | yes |

- **Pausing a live match from the panel takes two presses**, since a mistake would be seen by
  everyone.
- **Goals of a replay** come from its file, so they are there before it is
  watched. If the file is not found, each goal is added once it was seen.
- **When the game runs on [another PC](https://github.com/Quillianne/BakingCore/blob/main/docs/link.md)**,
  the replays are those saved there. That PC has to let this one control its game,
  and both need a BakingCore that knows how to show replays.
- **With several PCs linked**, the panel shows which one it controls, and lets you
  change it. This does not follow the main match of the app, so that a pause never
  goes to the wrong game. The shortcuts act on the same PC as the panel.
- **The HUD can hide by itself** at each match, never while you play.

The panel is in English or in French.

## Keyboard

These shortcuts work whichever window is in front, so also from inside the game.
Change them, or choose keys for the others, on the page of the plugin in the app.

| Shortcut | Keys at first |
| --- | --- |
| Pause or resume, in one press | `Ctrl` `Alt` `P` |
| Hide or show the HUD | `Ctrl` `Alt` `H` |
| Mark this moment of the replay | `Ctrl` `Alt` `M` |
| Follow the ball, the next or the previous player | none |
| Move by 5 seconds, slow down or speed up the replay | none |

While the panel has the focus, single keys are enough:

| Key | Effect |
| --- | --- |
| `1` to `9` | Follow the player with this number |
| `B` | Follow the ball |
| `Space` | Pause or resume |
| `H` | Hide or show the HUD |
| `←` `→` | Move by 5 seconds |
| `↑` `↓` | Faster or slower |
| `M` | Mark this moment |

## Use it from another plugin

A Stream Deck plugin, for example, can call the same functions as the panel. They
are described in [`contracts/cast.json`](contracts/cast.json):

```js
// In baking.json: "uses": { "baking.cast": "1.1" }
await baking.call("baking.cast@1/followPlayer", { shortcut: 3 });
baking.watch("baking.cast@1/state", ({ camera, hud }) => { /* ... */ });
```

The functions act on one PC, the target. `target` gives it, with the others that can
be chosen with `setTarget`.

A call fails with a reason when the game would ignore it, such as moving the
camera while playing.

## Work on it

You need Node.js 22.18 or later, and the `baking` tool, built from the BakingCore
repository with `cargo build`.

```sh
npm ci
npm run build
baking dev . --scenario spectator
```

`--scenario replay` and `--scenario player` show the other cases. Run
`npm run build -- --watch` in another terminal to follow your changes.

```sh
npm run check
BAKING=/path/to/baking npm test
```

Without `BAKING`, the tests that need the app are skipped.

## Not checked with the real game yet

Everything was tested with BakingCore's simulator and made-up replay files. Still
to be seen with Rocket League:

- whether the game shows the HUD again by itself between two matches;
- which name the game gives to a replay, and whether it is that of its file;
- replay files of other versions of the game, whose format is not documented. One of
  December 2026 was read well;
- whether an online match can be paused, and by whom;
- whether the shortcuts reach the app while the game is in front;
- the highest speed that a replay accepts.

The game never says what the camera view, the HUD or the speed are. The panel
shows what was last asked from here.

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE).
