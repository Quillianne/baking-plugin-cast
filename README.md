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
- **The moments of a replay**, which are goals, saves, shots, crossbars and
  demolitions, come from the Replays plugin, so they are there before the replay is
  watched. Their times are those of the clock of the match. What happened in the same
  attack is one moment, from where it began. If the
  replay is not found, each goal is added once it was seen.
- **When the game runs on [another PC](https://github.com/Quillianne/BakingCore/blob/main/docs/link.md)**,
  the replays are those saved there. That PC has to let this one control its game,
  and to have the Replays plugin. The panel offers to propose it.
- **A replay starts with the director**, where the game chooses the cameras, unless the
  Replays plugin starts it on you. A view that you chose stays when you move in the
  replay.
- **A player that you choose while the game opens the replay again** is followed as soon
  as it is there.
- **With several PCs linked**, the panel has a card for each one: click on it to control
  that PC. The card says what is on it: a match with its score and its clock, a replay,
  who plays there or whom the camera is on. This choice does not follow the main match of the app, so that a pause never
  goes to the wrong game.
- **The HUD can hide by itself** at each match, never while you play.

It needs the Replays plugin, which has the statistics and a page of its own. A bar at
the top of that page has the main controls of this panel. It acts on the PC whose match
or replay the page shows, whatever this panel controls.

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
| Director | The game chooses the cameras by itself. Lit when this was the last request |
| Back, forward, slower, faster | In a replay |

They act on the same PC as the panel. A single press pauses, unlike in the panel.

## Use it from another plugin

Another plugin can call the same functions as the panel. They are described in [`contracts/cast.json`](contracts/cast.json):

```js
// In baking.json: "uses": { "baking.cast": "2.0" }
await baking.call("baking.cast@2/followPlayer", { shortcut: 3 });
baking.watch("baking.cast@2/state", ({ camera, hud }) => { /* ... */ });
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
baking dev . ../baking-plugin-replays --scenario spectator
```

This runs it with the Replays plugin, built in the folder beside.

`--scenario replay` and `--scenario player` show the other cases. Run
`npm run build -- --watch` in another terminal to follow your changes.

```sh
npm run check
BAKING=/path/to/baking npm test
```

Without `BAKING`, the tests that need the app are skipped.

## Not checked with the real game yet

Everything was tested with BakingCore's simulator. Still
to be seen with Rocket League:

- whether the game shows the HUD again by itself between two matches;
- which name the game gives to a replay, and whether it is that of its file;
- whether an online match can be paused, and by whom;
- the highest speed that a replay accepts.

The game never says what the camera view, the HUD or the speed are. The panel
shows what was last asked from here.

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE). The page has the Barlow and Anton fonts, under
the SIL Open Font License: see [`web/licenses`](web/licenses).
