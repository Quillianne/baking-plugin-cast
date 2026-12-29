/**
 * Turns what a caster wants into commands, and remembers what was asked.
 *
 * The game ignores a command that does not apply without saying so. Refusing it
 * here, with a reason, is the only way for the caller to know.
 */

import { dirname } from "node:path";
import type { Command, GameEvent, GameState, Match } from "@bakingcore/sdk";
import {
  SKIP_SECONDS,
  nextSpeed,
  type CastState,
  type Inputs,
  type Moment,
  type ReplayChoice,
  type Settings,
  type Timeline,
} from "./contract.ts";
import { LinkedReplays, type ReplaySource } from "./linked-replays.ts";
import { ReplayFolders, gameFolders, type SavedReplay } from "./replay-folder.ts";

export interface Outside {
  send(command: Command): Promise<void>;
  /** Called after each change of what the plugin publishes. */
  changed(what: "state" | "timeline" | "settings"): void;
  warn(message: string): void;
  /** The replays of a game that runs on another PC. */
  replays: ReplaySource;
  /** Where the game of this PC saves its replays. */
  folders?: string[];
}

export const DEFAULT_SETTINGS: Settings = { hideHud: false, leadSeconds: 5, replayFolder: null };

const LISTED_REPLAYS = 50;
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

type StoredMoment = Moment & {
  /** More exact than the time, which the file does not give. */
  frame: number | null;
};

interface OpenReplay {
  /** Tells one replay from the next. */
  key: string;
  fileName: string | null;
  file: SavedReplay | null;
  moments: StoredMoment[];
}

export class Cast {
  #controlled = true;
  settings: Settings;
  readonly #outside: Outside;
  readonly #gameFolders: string[];
  readonly #replays = new ReplayFolders();
  readonly #linkedReplays: LinkedReplays;
  /** The PC of the game, which may be another one. */
  readonly #source: string;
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
  #lastPause: { paused: boolean; at: number } | null = null;
  #nextId = 1;
  #published = "";

  constructor(outside: Outside, settings: Partial<Settings> = {}, source = THIS_PC) {
    this.#source = source;
    this.#outside = outside;
    this.#linkedReplays = new LinkedReplays(outside.replays);
    this.#gameFolders = outside.folders ?? gameFolders();
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
  }

  /** Nothing is done by itself in a game that the caster does not control. */
  set controlled(controlled: boolean) {
    this.#controlled = controlled;
    this.#hideHud();
  }

  get state(): CastState {
    return {
      match: this.#match !== null,
      camera: this.#match !== null && this.#match.perspective !== "player",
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
      title: file?.header?.title ?? fileName,
      seconds: this.#length(),
      moments: moments.map(({ frame: _, ...moment }) => moment),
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
    this.#hideHud();
    this.#publishState();
  }

  /** Without the file, goals are only known once they were seen. */
  event(event: GameEvent): void {
    if (event.type !== "goalReplayed" || !this.#replay || this.#replay.file?.header) {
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
        frame: this.#match?.replayPosition?.frame ?? null,
        player: scorer?.name ?? null,
        team: scorer?.team ?? null,
      });
    }
  }

  async followBall(): Promise<void> {
    this.#needCamera();
    await this.#outside.send({ Command: "ChangePOV", Data: { Focus: "Ball" } });
  }

  async followPlayer({ shortcut }: Inputs["followPlayer"]): Promise<void> {
    const { players } = this.#needCamera();
    if (!players.some((player) => player.shortcut === shortcut)) {
      throw new Error(`no player has the shortcut ${shortcut}`);
    }
    await this.#outside.send({ Command: "ChangePOV", Data: { Focus: String(shortcut) } });
  }

  async setView({ view }: Inputs["setView"]): Promise<void> {
    this.#needCamera();
    await this.#outside.send({ Command: "ChangePOV", Data: { Perspective: view } });
    this.#view = view;
    this.#publishState();
  }

  async setPaused({ paused }: Inputs["setPaused"]): Promise<void> {
    this.#needMatch();
    await this.#outside.send({ Command: "SetMatchPaused", Data: { bPaused: paused } });
    this.#lastPause = { paused, at: Date.now() };
  }

  async setHud({ visible }: Inputs["setHud"]): Promise<void> {
    await this.#outside.send({ Command: "SetHUDVisibility", Data: { bVisible: visible } });
    this.#hud = visible;
    this.#publishState();
  }

  async listReplays(): Promise<ReplayChoice[]> {
    const replays = this.#isLinked()
      ? await this.#linkedReplays.list(this.#source, LISTED_REPLAYS)
      : await this.#replays.list(this.#folders(), LISTED_REPLAYS);
    return replays.map(({ file, path, savedAt, header }) => ({
      // The game finds by name only what is in its own folder.
      file: path === null || this.#gameFolders.includes(dirname(path)) ? file : path,
      name: header?.title ?? file,
      savedAt,
      score: header?.score ?? null,
      map: header?.map ?? null,
    }));
  }

  async loadReplay({ file }: Inputs["loadReplay"]): Promise<void> {
    const isPath = /[\\/]/.test(file);
    if (isPath && this.#isLinked()) {
      throw new Error("the game runs on another PC, which only opens its own replays");
    }
    const Data = isPath ? { Path: file } : { FileName: file };
    await this.#outside.send({ Command: "LoadReplay", Data });
  }

  async seek({ seconds }: Inputs["seek"]): Promise<void> {
    this.#needReplay();
    await this.#seekTo(seconds, null);
  }

  async skip({ seconds }: Inputs["skip"]): Promise<void> {
    this.#needReplay();
    const position = this.#position();
    if (position === null) {
      throw new Error("the game does not say where the replay is");
    }
    await this.#seekTo(position + seconds, null);
  }

  async setSpeed({ speed }: Inputs["setSpeed"]): Promise<void> {
    this.#needReplay();
    await this.#outside.send({ Command: "SetGameSpeed", Data: { Speed: speed } });
    this.#speed = speed;
    this.#publishState();
  }

  async goToMoment({ id }: Inputs["goToMoment"]): Promise<void> {
    const moment = this.#needReplay().moments.find((moment) => moment.id === id);
    if (!moment) {
      throw new Error("this moment does not exist any more");
    }
    const lead = moment.kind === "goal" ? this.settings.leadSeconds : 0;
    const frame = moment.frame === null ? null : moment.frame - lead * this.#fps();
    await this.#seekTo(moment.seconds - lead, frame);
  }

  addMark(): void {
    this.#needReplay();
    const seconds = this.#position();
    if (seconds === null) {
      throw new Error("the game does not say where the replay is");
    }
    this.#add({ kind: "mark", seconds, frame: null, player: null, team: null });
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
    if (changes.replayFolder !== undefined && this.#replay && !this.#replay.file) {
      void this.#findFile(this.#replay);
    }
  }

  /**
   * What each shortcut of `baking.json` does. Its keys are pressed on purpose, so
   * a pause needs no second press.
   */
  readonly shortcuts: Record<string, () => Promise<void> | void> = {
    pause: () => this.setPaused({ paused: !this.#paused() }),
    hud: () => this.setHud({ visible: this.#hud === false }),
    mark: () => this.addMark(),
    ball: () => this.followBall(),
    nextPlayer: () => this.#changePlayer(1),
    previousPlayer: () => this.#changePlayer(-1),
    back: () => this.skip({ seconds: -SKIP_SECONDS }),
    forward: () => this.skip({ seconds: SKIP_SECONDS }),
    slower: () => this.#changeSpeed(-1),
    faster: () => this.#changeSpeed(1),
  };

  /** In the order of the shortcuts of the game, and round again after the last. */
  async #changePlayer(step: 1 | -1): Promise<void> {
    const { players, target } = this.#needCamera();
    const order = players
      .filter(({ team }) => team !== null)
      .map(({ shortcut }) => shortcut)
      .sort((a, b) => a - b);
    const current = order.indexOf(target?.shortcut ?? -1);
    const next = current === -1 && step === -1 ? -1 : current + step;
    const shortcut = order.at(next % order.length);
    if (shortcut !== undefined) {
      await this.followPlayer({ shortcut });
    }
  }

  async #changeSpeed(step: 1 | -1): Promise<void> {
    this.#needReplay();
    const speed = nextSpeed(this.#speed, step);
    if (speed !== undefined) {
      await this.setSpeed({ speed });
    }
  }

  #needMatch(): Match {
    if (!this.#match) {
      throw new Error("no match is open");
    }
    return this.#match;
  }

  #needCamera(): Match {
    const match = this.#needMatch();
    if (!this.state.camera) {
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

  /** Right after a command, this is what was asked. */
  #paused(): boolean {
    if (this.#lastPause && Date.now() - this.#lastPause.at < COMMAND_DELAY_MS) {
      return this.#lastPause.paused;
    }
    return this.#match?.paused ?? false;
  }

  /** The game runs on another PC, so the files of this one are of no use. */
  #isLinked(): boolean {
    return this.#source !== THIS_PC;
  }

  #folders(): string[] {
    const { replayFolder } = this.settings;
    return replayFolder ? [...this.#gameFolders, replayFolder] : this.#gameFolders;
  }

  #fps(): number {
    return this.#replay?.file?.header?.framesPerSecond ?? DEFAULT_FPS;
  }

  #length(): number | null {
    const frames = this.#replay?.file?.header?.frames;
    return frames ? frames / this.#fps() : null;
  }

  /** In seconds. Right after a move, this is where the replay is going. */
  #position(): number | null {
    if (this.#lastSeek && Date.now() - this.#lastSeek.at < COMMAND_DELAY_MS) {
      return this.#lastSeek.seconds;
    }
    const position = this.#match?.replayPosition;
    if (!position) {
      return null;
    }
    return position.seconds ?? (position.frame === null ? null : position.frame / this.#fps());
  }

  async #seekTo(seconds: number, frame: number | null): Promise<void> {
    const target = Math.min(Math.max(seconds, 0), this.#length() ?? Infinity);
    const Data =
      frame === null ? { TimeSeconds: target } : { Frame: Math.max(Math.round(frame), 0) };
    await this.#outside.send({ Command: "SeekReplay", Data });
    this.#lastSeek = { seconds: target, at: Date.now() };
  }

  #add(moment: Omit<StoredMoment, "id">): void {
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
    const fileName = match.savedReplay?.fileName ?? null;
    const replayKey = `${match.key} ${fileName ?? ""}`;
    if (this.#replay?.key !== replayKey) {
      const last = this.#lastReplay();
      if (last && (fileName === null || fileName === last.fileName)) {
        // The same one again, with its marks.
        last.key = replayKey;
        if (this.#replay !== last) {
          this.#replay = last;
          this.#outside.changed("timeline");
        }
        return;
      }
      this.#replay = { key: replayKey, fileName, file: null, moments: [] };
      this.#lastSeek = null;
      this.#outside.changed("timeline");
      void this.#findFile(this.#replay);
    }
  }

  /** The file gives the goals and the length before the replay is watched. */
  async #findFile(replay: OpenReplay): Promise<void> {
    const name = replay.fileName;
    if (!name) {
      return;
    }
    const file = this.#isLinked()
      ? await this.#linkedReplays.find(this.#source, name)
      : await this.#replays.find(this.#folders(), name);
    // Another replay may have been opened in the meantime.
    if (!file?.header || this.#replay !== replay) {
      return;
    }
    replay.file = file;
    replay.moments = replay.moments.filter((moment) => moment.kind === "mark");
    for (const { frame, player, team } of file.header.goals) {
      const seconds = frame / file.header.framesPerSecond;
      this.#add({ kind: "goal", seconds, frame, player: player || null, team });
    }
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
