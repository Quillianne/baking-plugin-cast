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
- **Pause and resume are two buttons**, always there, since the game does not say
  that it was already paused. In a replay, the panel sees it from the position.
- **Goals of a replay** come from its file, so they are there before it is
  watched. If the file is not found, each goal is added once it was seen.
- **Highlights** that the game kept in the file can be shown among the goals. It
  does not say what they are, so they are only marked as highlights.
- **The statistics of the players** at the end of the match are under the list of
  goals, closed until you open them since they give away the result.
- **When the game runs on [another PC](https://github.com/Quillianne/BakingCore/blob/main/docs/link.md)**,
  the replays are those saved there. That PC has to let this one control its game,
  and both need a BakingCore that knows how to show replays.
- **With several PCs linked**, the panel shows which one it controls, and lets you
  change it. This does not follow the main match of the app, so that a pause never
  goes to the wrong game.
- **The HUD can hide by itself** at each match, never while you play.

The panel is in English or in French.

## Keyboard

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

## On a Stream Deck

With the Stream Deck plugin, these keys can be placed on the device:

| Key | |
| --- | --- |
| Pause or resume | Shows what the next press does |
| Show or hide the HUD | The game does not say whether it is shown: this is the last request |
| Ball, blue 1 to 4, orange 1 to 4 | The name and the team color of the player who has this place, lit when the camera is on them. Dimmed while you play |
| Back, forward, slower, faster | In a replay |

They act on the same PC as the panel. A single press pauses, unlike in the panel.

## Use it from another plugin

Another plugin can call the same functions as the panel. They are described in [`contracts/cast.json`](contracts/cast.json):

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
- the highest speed that a replay accepts.

The game never says what the camera view, the HUD or the speed are. The panel
shows what was last asked from here.

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE).
