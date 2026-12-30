/**
 * Turns what a caster wants into commands, and remembers what was asked.
 *
 * The game ignores a command that does not apply without saying so. Refusing it
 * here, with a reason, is the only way for the caller to know.
 */

import { Aim, commandOf, type Shot } from "./aim.ts";
import type { Command, GameEvent, GameState, Match } from "@bakingcore/sdk";
import type { CastState, Inputs, Moment, Settings, Timeline } from "./contract.ts";
import type { Answer, MomentPlace, ReplayAnalysis, ReplayEvent } from "./replays.ts";

export interface Outside {
  send(command: Command): Promise<void>;
  /** Called after each change of what the plugin publishes. */
  changed(what: "state" | "timeline" | "settings"): void;
  warn(message: string): void;
  /** What the Replays plugin says of a replay, on the PC of its game. */
  read(name: string): Promise<Answer<ReplayAnalysis>>;
  /** The Replays plugin goes there, and takes the camera as the user wants. */
  go(to: MomentPlace): Promise<void>;
  /** Whether the Replays plugin starts the open replay on the user. */
  startsOnMe(): Promise<Answer<boolean | null>>;
}

export const DEFAULT_SETTINGS: Settings = {
  hideHud: false,
  leadSeconds: 5,
  showHighlights: true,
};

const DEFAULT_FPS = 30;
/** How BakingCore calls the game of this PC. */
export const THIS_PC = "local";
/**
 * Moving in a replay can make the game open it again as another match, without
 * saying that it is a replay. One that follows this soon is taken for the same.
 */
const REOPENING_MS = 15_000;
/** The state takes a moment to show the effect of a command. */
const COMMAND_DELAY_MS = 1000;
/** The other PC may be away, or its user may still have to accept. */
const RETRY_MS = 3000;
/** How long a replay that disappears may only be opening again. */
const BACK_MS = 3000;
/** Between two questions about a replay that opens. */
const ASK_MS = 500;
/** By then, whoever watches a replay has their view. */
const OPENS_MS = 15_000;

interface OpenReplay {
  /** Tells one replay from the next. */
  key: string;
  fileName: string | null;
  file: ReplayAnalysis | null;
  moments: Moment[];
  /** The view that was asked for, which stays when the game opens it again. */
  view: CastState["view"];
}

export class Cast {
  #controlled = true;
  /** Shown by the Analysis page, whose bar controls it too. */
  shown = false;
  readonly #aim = new Aim();
  /** A replay that was just opened, and has no view of its own yet. */
  #opening: { replay: OpenReplay; until: number; askAt: number } | null = null;
  /** A state came before: what is open then was opened since. */
  #started = false;
  settings: Settings;
  readonly #outside: Outside;
  #match: Match | null = null;
  #matchKey: string | null = null;
  #hud: boolean | null = null;
  #view: CastState["view"] = null;
  #speed = 1;
  /** The match in which the HUD was hidden without being asked again. */
  #hudHiddenFor: string | null = null;
  #replay: OpenReplay | null = null;
  /** The replay that was just closed, in case the game opens it again. */
  #closed: { replay: OpenReplay; at: number } | null = null;
  /** The match that carries on with a replay, although the game does not say so. */
  #reopenedAs: string | null = null;
  #lastSeek: { seconds: number; at: number } | null = null;
  #nextId = 1;
  #published = "";

  constructor(outside: Outside, settings: Partial<Settings> = {}) {
    this.#outside = outside;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
  }

  /** Nothing is done by itself in a game that the caster does not control. */
  set controlled(controlled: boolean) {
    this.#controlled = controlled;
    this.#hideHud();
  }

  get match(): Match | null {
    return this.#match;
  }

  get state(): CastState {
    return {
      match: this.#match !== null,
      camera: this.#hasCamera() || this.#isComingBack(),
      wanted: this.#aim.player,
      replay: this.#inReplay(),
      hud: this.#hud,
      view: this.#view,
      speed: this.#speed,
    };
  }

  get timeline(): Timeline | null {
    if (!this.#replay) {
      return null;
    }
    const { file, fileName, moments } = this.#replay;
    return {
      title: file?.title ?? fileName,
      seconds: file?.seconds ?? null,
      framesPerSecond: this.#fps(),
      ...(file?.clock && { clock: file.clock }),
      moments,
    };
  }

  update({ match }: GameState): void {
    this.#match = match;
    // After a cut in the connection, the same match keeps what was asked.
    if (match && match.key !== this.#matchKey) {
      this.#matchKey = match.key;
      this.#hud = null;
      this.#view = null;
      this.#speed = 1;
    }
    this.#followReplay();
    this.#aim.see(this.#hasCamera() ? match : null, Date.now());
    this.#started = true;
    this.#hideHud();
    this.#publishState();
  }

  /** To call often, since a replay that is paused sends nothing. */
  tick(now = Date.now()): void {
    const command = this.#aim.next(this.#hasCamera() ? this.#match : null, now);
    if (command) {
      this.#outside.send(command).catch((error: Error) => {
        this.#aim.forget();
        this.#outside.warn(`the camera did not move: ${error.message}`);
      });
    }
    this.#startOnDirector(now);
    this.#publishState();
  }

  /** The Replays plugin put the camera on a player. */
  cameraPut(): void {
    this.#opening = null;
    this.#aim.forget();
    this.#setView("PlayerView");
  }

  /** Without the file, goals are only known once they were seen. */
  event(event: GameEvent): void {
    if (event.type !== "goalReplayed" || !this.#replay || this.#replay.file) {
      return;
    }
    const position = this.#position();
    const { scorer, speed } = event.data;
    // The game may announce a goal again at the end, with nothing about it.
    if (position === null || (!scorer && speed === 0)) {
      return;
    }
    const known = this.#replay.moments.some(
      ({ kind, seconds }) => kind === "goal" && Math.abs(seconds - position) < 2,
    );
    if (!known) {
      this.#add({
        kind: "goal",
        seconds: position,
        player: scorer?.name ?? null,
        team: scorer?.team ?? null,
        other: null,
        epic: false,
      });
    }
  }

  async followBall(): Promise<void> {
    // The view of a player is left, and the game does not say for which one.
    await this.#move({ player: null }, null);
  }

  async followPlayer({ shortcut }: Inputs["followPlayer"]): Promise<void> {
    // The game goes to the view of this player by itself.
    await this.#move({ player: shortcut }, "PlayerView");
  }

  async setView({ view }: Inputs["setView"]): Promise<void> {
    await this.#move({ view }, view);
  }

  async setPaused({ paused }: Inputs["setPaused"]): Promise<void> {
    this.#needMatch();
    await this.#outside.send({ Command: "SetMatchPaused", Data: { bPaused: paused } });
  }

  async setHud({ visible }: Inputs["setHud"]): Promise<void> {
    await this.#outside.send({ Command: "SetHUDVisibility", Data: { bVisible: visible } });
    this.#hud = visible;
    this.#publishState();
  }

  async seek({ seconds }: Inputs["seek"]): Promise<void> {
    this.#needReplay();
    await this.#seekTo(seconds);
  }

  async skip({ seconds }: Inputs["skip"]): Promise<void> {
    this.#needReplay();
    const position = this.#position();
    if (position === null) {
      throw new Error("the game does not say where the replay is");
    }
    await this.#seekTo(position + seconds);
  }

  async setSpeed({ speed }: Inputs["setSpeed"]): Promise<void> {
    this.#needReplay();
    await this.#outside.send({ Command: "SetGameSpeed", Data: { Speed: speed } });
    this.#speed = speed;
    this.#publishState();
  }

  async goToMoment({ id }: Inputs["goToMoment"]): Promise<void> {
    const { moments, file } = this.#needReplay();
    const moment = moments.find((moment) => moment.id === id);
    if (!moment) {
      throw new Error("this moment does not exist any more");
    }
    const lead = moment.kind === "mark" ? 0 : this.settings.leadSeconds;
    const seconds = Math.max((moment.start ?? moment.seconds) - lead, 0);
    if (file && moment.kind !== "mark") {
      try {
        await this.#outside.go({ seconds, player: moment.player, team: moment.team });
        this.#lastSeek = { seconds, at: Date.now() };
        return;
      } catch (error) {
        this.#outside.warn(`Replays could not go to a moment: ${error}`);
      }
    }
    await this.#seekTo(seconds);
  }

  addMark(): void {
    this.#needReplay();
    const seconds = this.#position();
    if (seconds === null) {
      throw new Error("the game does not say where the replay is");
    }
    this.#add({ kind: "mark", seconds, player: null, team: null, other: null, epic: false });
  }

  removeMark({ id }: Inputs["removeMark"]): void {
    const replay = this.#needReplay();
    replay.moments = replay.moments.filter((moment) => moment.id !== id || moment.kind !== "mark");
    this.#outside.changed("timeline");
  }

  configure(changes: Inputs["configure"]): void {
    this.settings = { ...this.settings, ...changes };
    this.#outside.changed("settings");
    if (changes.hideHud) {
      this.#hudHiddenFor = null;
    }
    this.#hideHud();
  }

  /** At once, or as soon as the game has opened the replay again. */
  async #move(shot: Shot, view: CastState["view"]): Promise<void> {
    const player = "player" in shot ? shot.player : null;
    const isHere = player === null || this.#match?.players.some(({ shortcut }) => shortcut === player);
    const later = this.#isComingBack() || (this.#inReplay() && !this.#aim.isReady(Date.now()));
    if (!later) {
      this.#needCamera();
      if (!isHere) throw new Error(`no player has the shortcut ${player}`);
      await this.#outside.send(commandOf(shot));
    }
    // Whoever chooses keeps their choice.
    this.#opening = null;
    this.#aim.ask(shot, !later, Date.now());
    this.#setView(view);
  }

  #setView(view: CastState["view"]): void {
    this.#view = view;
    const replay = this.#lastReplay();
    if (replay) replay.view = view;
    this.#publishState();
  }

  /**
   * A replay starts with the director, unless the user already chose a view or the
   * Replays plugin starts it on them.
   */
  #startOnDirector(now: number): void {
    const opening = this.#opening;
    if (!opening || now < opening.askAt) return;
    if (now > opening.until) {
      this.#opening = null;
      return;
    }
    if (this.#replay !== opening.replay || !this.#hasCamera() || !this.#aim.isReady(now)) return;
    if (!this.#controlled && !this.shown) {
      this.#opening = null;
      return;
    }
    opening.askAt = Infinity;
    this.#outside.startsOnMe().then(
      async ({ value, problem }) => {
        if (this.#opening !== opening) return;
        // Without an answer, the camera is left alone.
        if (problem === null && value === null) opening.askAt = Date.now() + ASK_MS;
        else this.#opening = null;
        if (value === true) this.#setView("PlayerView");
        if (value === false) await this.setView({ view: "Camera_Director" });
      },
    ).catch((error: Error) => {
      if (this.#opening === opening) this.#opening = null;
      this.#outside.warn(`the replay did not start with the director: ${error.message}`);
    });
  }

  #hasCamera(): boolean {
    return this.#match !== null && this.#match.perspective !== "player";
  }

  /** After a move, the game closes the replay for a moment. */
  #isComingBack(): boolean {
    return (
      this.#replay === null &&
      this.#closed !== null &&
      Date.now() - this.#closed.at < BACK_MS &&
      this.#match?.perspective !== "player"
    );
  }

  #needMatch(): Match {
    if (!this.#match) {
      throw new Error("no match is open");
    }
    return this.#match;
  }

  #needCamera(): Match {
    const match = this.#needMatch();
    if (!this.#hasCamera()) {
      throw new Error("the camera only moves for a spectator or in a replay");
    }
    return match;
  }

  #needReplay(): OpenReplay {
    if (!this.#replay) {
      throw new Error("no replay is open");
    }
    return this.#replay;
  }

  #fps(): number {
    return this.#replay?.file?.framesPerSecond ?? DEFAULT_FPS;
  }

  /**
   * In seconds of the recording: its frames, at their nominal rate. The time that
   * the game gives runs ahead of them, by half a minute at the end of a match,
   * while the file places the goals by frame.
   *
   * Right after a move, this is where the replay is going.
   */
  #position(): number | null {
    if (this.#lastSeek && Date.now() - this.#lastSeek.at < COMMAND_DELAY_MS) {
      return this.#lastSeek.seconds;
    }
    const position = this.#match?.replayPosition;
    if (!position) {
      return null;
    }
    return position.frame === null ? position.seconds : position.frame / this.#fps();
  }

  async #seekTo(seconds: number): Promise<void> {
    const target = Math.min(Math.max(seconds, 0), this.#replay?.file?.seconds ?? Infinity);
    // A game that gives no frame only has its own time to go by.
    const byTime = this.#match?.replayPosition?.frame === null;
    const Data = byTime ? { TimeSeconds: target } : { Frame: Math.round(target * this.#fps()) };
    await this.#outside.send({ Command: "SeekReplay", Data });
    this.#lastSeek = { seconds: target, at: Date.now() };
  }

  #add(moment: Omit<Moment, "id">): void {
    if (this.#replay) {
      this.#replay.moments.push({ id: this.#nextId++, ...moment });
      this.#replay.moments.sort((a, b) => a.seconds - b.seconds);
      this.#outside.changed("timeline");
    }
  }

  #inReplay(): boolean {
    const match = this.#match;
    return match !== null && (isReplay(match) || match.key === this.#reopenedAs);
  }

  /** The replay open a moment ago, or still open. */
  #lastReplay(): OpenReplay | null {
    if (this.#replay) {
      return this.#replay;
    }
    const closed = this.#closed;
    return closed && Date.now() - closed.at < REOPENING_MS ? closed.replay : null;
  }

  #followReplay(): void {
    const match = this.#match;
    if (match?.replayPosition && match.perspective !== "player" && this.#lastReplay()) {
      this.#reopenedAs = match.key;
    }
    if (!match || !this.#inReplay()) {
      if (this.#replay) {
        this.#closed = { replay: this.#replay, at: Date.now() };
        this.#replay = null;
        this.#lastSeek = null;
        this.#outside.changed("timeline");
      }
      return;
    }
    // The name is empty when BakingCore connected after the replay was opened.
    const fileName = match.savedReplay?.fileName || null;
    const replayKey = `${match.key} ${fileName ?? ""}`;
    if (this.#replay?.key !== replayKey) {
      const last = this.#lastReplay();
      if (last && (fileName === null || fileName === last.fileName)) {
        // The same one again, with its marks.
        last.key = replayKey;
        this.#view = last.view;
        if (this.#replay !== last) {
          this.#replay = last;
          this.#outside.changed("timeline");
        }
        return;
      }
      this.#replay = { key: replayKey, fileName, file: null, moments: [], view: null };
      this.#aim.forget();
      // One that was there before this plugin is left as it is.
      const isNew = this.#started && fileName !== null;
      this.#opening = isNew ? { replay: this.#replay, until: Date.now() + OPENS_MS, askAt: 0 } : null;
      this.#lastSeek = null;
      this.#outside.changed("timeline");
      void this.#read(this.#replay);
    }
  }

  /** The file gives the moments and the length before the replay is watched. */
  async #read(replay: OpenReplay): Promise<void> {
    if (!replay.fileName) {
      return;
    }
    const { value } = await this.#outside.read(replay.fileName).catch((error: Error) => {
      this.#outside.warn(`the replay was not read: ${error.message}`);
      return { value: null, problem: "unreadable" };
    }).then((answer) => {
      if (answer.problem !== null && answer.problem !== "unreadable") {
        setTimeout(() => this.#replay === replay && void this.#read(replay), RETRY_MS);
      }
      return answer;
    });
    // Another replay may have been opened in the meantime.
    if (!value || this.#replay !== replay) {
      return;
    }
    replay.file = value;
    const marks = replay.moments.filter((moment) => moment.kind === "mark");
    const moments = byAttack(value).map((moment) => ({ ...moment, id: this.#nextId++ }));
    replay.moments = [...marks, ...moments].sort((a, b) => a.seconds - b.seconds);
    this.#outside.changed("timeline");
  }

  /** Never for a player, who needs it. */
  #hideHud(): void {
    const match = this.#match;
    if (
      this.#controlled &&
      this.settings.hideHud &&
      match &&
      (match.perspective === "spectator" || this.#inReplay()) &&
      this.#hudHiddenFor !== match.key
    ) {
      this.#hudHiddenFor = match.key;
      this.setHud({ visible: false }).catch((error: Error) =>
        this.#outside.warn(`the HUD was not hidden: ${error.message}`),
      );
    }
  }

  #publishState(): void {
    const state = JSON.stringify(this.state);
    if (state !== this.#published) {
      this.#published = state;
      this.#outside.changed("state");
    }
  }
}

/** One moment for each attack, or for each event with an older Replays plugin. */
function byAttack({ events, moments }: ReplayAnalysis): Omit<Moment, "id">[] {
  const known = new Map(events.map((event) => [event.id, event]));
  const plain = ({ kind, seconds, player, team, other, epic }: ReplayEvent) => ({
    kind, seconds, player, team, other, epic,
  });
  if (!moments) return events.map(plain);
  return moments.flatMap(({ start, main, events }) => {
    const event = known.get(main);
    if (!event) return [];
    const at = events.indexOf(main);
    const kinds = (ids: number[]) => ids.flatMap((id) => known.get(id)?.kind ?? []);
    return [{ ...plain(event), start, before: kinds(events.slice(0, at)), after: kinds(events.slice(at + 1)) }];
  });
}

/**
 * When BakingCore connects after a replay was opened, it does not know that this
 * is one. Only the position in the replay shows it, which a goal replay may give
 * too.
 */
function isReplay(match: Match): boolean {
  return (
    match.savedReplay !== null ||
    (match.joinedInProgress && match.replayPosition !== null && match.perspective !== "player")
  );
}
