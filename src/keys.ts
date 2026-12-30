/** The keys for the Stream Deck plugin, whose contract explains what each one can show. */

import type { Match, Player } from "@bakingcore/sdk";
import type { Cast } from "./cast.ts";
import { SKIP_SECONDS, nextSpeed } from "./contract.ts";
import { Stillness } from "./panel/still.ts";

type Text = string | { en: string; fr: string };

export interface Look {
  title: Text;
  subtitle?: Text;
  color?: string;
  lit?: boolean;
  disabled?: boolean;
}

const t = (en: string, fr: string) => ({ en, fr });
const CAMERA = t("Camera", "Caméra");
const REPLAY = "Replay";

/** `blue1` to `orange4`: a place in a team, whoever has it in this match. */
const PLACES = [
  ...[1, 2, 3, 4].map((place) => ({ key: `blue${place}`, team: 0, place, name: t(`Blue ${place}`, `Bleu ${place}`) })),
  ...[1, 2, 3, 4].map((place) => ({ key: `orange${place}`, team: 1, place, name: `Orange ${place}` })),
];

export class CastKeys {
  readonly #cast: () => Cast;
  readonly #still = new Stillness();
  readonly #now: () => number;

  /** `cast` gives the one that is controlled now. */
  constructor(cast: () => Cast, now: () => number = Date.now) {
    this.#cast = cast;
    this.#now = now;
  }

  /** To call often: a replay that stands still sends nothing, and is then paused. */
  looks(): Record<string, Look | null> {
    const cast = this.#cast();
    const { state, match } = cast;
    const paused = this.#isPaused();
    const noReplay = !state.replay;
    const speed = (step: 1 | -1) => ({
      subtitle: noReplay ? REPLAY : `× ${state.speed}`,
      disabled: noReplay || nextSpeed(state.speed, step) === undefined,
    });
    return {
      pause: paused
        ? { title: t("Resume", "Reprendre"), color: "#ffd166", lit: true }
        : { title: "Pause", disabled: !match },
      ball: { title: t("Ball", "Ballon"), subtitle: CAMERA, disabled: !state.camera },
      // The game does not say its view: this is the last request.
      director: {
        title: t("Director", "Réalisateur"),
        subtitle: CAMERA,
        lit: state.camera && state.view === "Camera_Director",
        disabled: !state.camera,
      },
      hud: {
        title: state.hud === false ? t("Show", "Afficher") : t("Hide", "Masquer"),
        subtitle: "HUD",
        disabled: !match,
      },
      back: { title: `−${SKIP_SECONDS} s`, subtitle: REPLAY, disabled: noReplay },
      forward: { title: `+${SKIP_SECONDS} s`, subtitle: REPLAY, disabled: noReplay },
      slower: { title: t("Slower", "Ralentir"), ...speed(-1) },
      faster: { title: t("Faster", "Accélérer"), ...speed(1) },
      ...Object.fromEntries(
        PLACES.map(({ key, team, place, name }) => {
          if (!match) return [key, { title: name, subtitle: CAMERA, disabled: true }];
          const player = playerAt(match, team, place);
          if (!player) return [key, null];
          const color = match.teams.find(({ number }) => number === team)?.primaryColor;
          const lit = state.camera && (state.wanted ?? match.target?.shortcut) === player.shortcut;
          const subtitle = lit ? t("Camera here", "Caméra ici") : name;
          const look = { title: player.name || name, subtitle, lit, disabled: !state.camera };
          return [key, color === undefined ? look : { ...look, color }];
        }),
      ),
    };
  }

  /** Fails with a reason when the game would ignore it. */
  async press(key: string): Promise<void> {
    const cast = this.#cast();
    const { state, match } = cast;
    switch (key) {
      case "pause":
        return cast.setPaused({ paused: !this.#isPaused() });
      case "ball":
        return cast.followBall();
      case "director":
        return cast.setView({ view: "Camera_Director" });
      case "hud":
        return cast.setHud({ visible: state.hud === false });
      case "back":
        return cast.skip({ seconds: -SKIP_SECONDS });
      case "forward":
        return cast.skip({ seconds: SKIP_SECONDS });
      case "slower":
      case "faster": {
        const speed = nextSpeed(state.speed, key === "faster" ? 1 : -1);
        if (speed !== undefined) await cast.setSpeed({ speed });
        return;
      }
    }
    const place = PLACES.find((place) => place.key === key);
    if (!place) throw new Error(`there is no key ${key}`);
    const player = match && playerAt(match, place.team, place.place);
    if (!player) throw new Error("nobody has this place in the match");
    await cast.followPlayer({ shortcut: player.shortcut });
  }

  #isPaused(): boolean {
    const { state, match } = this.#cast();
    const position = state.replay ? match?.replayPosition : null;
    this.#still.see(position?.frame ?? position?.seconds ?? null, this.#now());
    return this.#still.isPaused(match?.paused ?? false, this.#now());
  }
}

/** In the order of the game, the same as its keyboard shortcuts for spectators. */
function playerAt(match: Match, team: number, place: number): Player | undefined {
  return match.players
    .filter((player) => player.team === team)
    .sort((a, b) => a.shortcut - b.shortcut)[place - 1];
}
