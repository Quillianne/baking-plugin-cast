/**
 * One `Cast` for each PC, and the one that the caster controls.
 *
 * This choice does not follow the main match of the app: looking at another match
 * must never move a command to its game.
 */

import type { Command, GameEvent, GameState, SourceInfo } from "@bakingcore/sdk";
import { Cast, THIS_PC, type Outside } from "./cast.ts";
import type { Inputs, Settings, Target } from "./contract.ts";
import type { MomentPlace } from "./replays.ts";

export interface AllOutside extends Omit<Outside, "send" | "changed" | "read" | "go" | "startsOnMe"> {
  send(command: Command, source: string): Promise<void>;
  read(name: string, source: string): ReturnType<Outside["read"]>;
  go(to: MomentPlace, source: string): Promise<void>;
  startsOnMe(source: string): ReturnType<Outside["startsOnMe"]>;
  /** Called after each change of what the plugin publishes. */
  changed(what: "state" | "timeline" | "settings" | "target"): void;
}

export class Casts {
  settings: Settings;
  readonly #outside: AllOutside;
  readonly #casts = new Map<string, Cast>();
  #pcs: Target["pcs"] = [{ source: THIS_PC, name: "" }];
  /** Chosen by the user, who may have unlinked this PC since. */
  #chosen: string | null;
  #source = THIS_PC;
  /** The one of the Analysis page. */
  #shown: string | null = null;
  /** The first list of the PCs came. */
  #ready = false;

  constructor(outside: AllOutside, settings: Partial<Settings> = {}, chosen: string | null = null) {
    this.#outside = outside;
    this.#chosen = chosen;
    this.settings = this.#cast(THIS_PC, settings).settings;
  }

  /** The one that receives the commands. */
  get controlled(): Cast {
    return this.#cast(this.#source);
  }

  /** The one of this PC, whichever is controlled. */
  on(source: string): Cast {
    if (!this.#has(source)) throw new Error("this PC is not linked any more");
    return this.#cast(source);
  }

  get target(): Target {
    return { source: this.#source, pcs: this.#pcs };
  }

  update(state: GameState, source: string): void {
    this.#cast(source).update(state);
  }

  event(event: GameEvent, source: string): void {
    this.#cast(source).event(event);
  }

  tick(): void {
    for (const cast of this.#casts.values()) cast.tick();
  }

  /** The Analysis page now shows the game of this PC. */
  show(source: string): void {
    this.#shown = source;
    for (const [other, cast] of this.#casts) cast.shown = other === source;
  }

  /** The Replays plugin put the camera of this PC on a player. */
  cameraPut(source: string): void {
    this.#casts.get(source)?.cameraPut();
  }

  /** The PCs that BakingCore follows. */
  follow(sources: Pick<SourceInfo, "id" | "name" | "active">[]): void {
    this.#pcs = sources.map(({ id, name }) => ({ source: id, name }));
    for (const source of this.#casts.keys()) {
      if (source !== THIS_PC && !this.#has(source)) this.#casts.delete(source);
    }
    let next = this.#source;
    if (this.#chosen !== null) {
      // BakingCore may give the linked PCs a little after this one.
      next = this.#chosen;
    } else if (!this.#ready) {
      // Until the user chooses, the main match is a good start.
      next = sources.find(({ active }) => active)?.id ?? THIS_PC;
    }
    this.#ready = true;
    this.#control(this.#has(next) ? next : THIS_PC);
  }

  setTarget({ source }: Inputs["setTarget"]): void {
    if (!this.#has(source)) {
      throw new Error("this PC is not linked any more");
    }
    this.#chosen = source;
    this.#control(source);
  }

  configure(changes: Inputs["configure"]): void {
    this.settings = { ...this.settings, ...changes };
    for (const cast of this.#casts.values()) cast.configure(changes);
    this.#outside.changed("settings");
  }

  #has(source: string): boolean {
    return this.#pcs.some((pc) => pc.source === source);
  }

  #control(source: string): void {
    const changed = source !== this.#source;
    if (changed) {
      this.controlled.controlled = false;
      this.#source = source;
      this.controlled.controlled = true;
    }
    this.#outside.changed("target");
    if (changed) {
      this.#outside.changed("state");
      this.#outside.changed("timeline");
    }
  }

  #cast(source: string, settings: Partial<Settings> = this.settings): Cast {
    let cast = this.#casts.get(source);
    if (!cast) {
      const outside = this.#outside;
      cast = new Cast(
        {
          ...outside,
          send: (command) => outside.send(command, source),
          read: (name) => outside.read(name, source),
          go: (to) => outside.go(to, source),
          startsOnMe: () => outside.startsOnMe(source),
          changed: (what) => {
            if (what !== "settings" && source === this.#source) outside.changed(what);
          },
        },
        settings,
      );
      cast.controlled = source === this.#source;
      cast.shown = source === this.#shown;
      this.#casts.set(source, cast);
    }
    return cast;
  }
}
