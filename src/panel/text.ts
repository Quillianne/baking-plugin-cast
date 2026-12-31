/** The words of the panel, in the language of the app. */

import type { Moment } from "../contract.ts";
import type { Problem } from "../replays.ts";
import type { Place } from "./place.ts";

type Told = Pick<Moment, "kind" | "player" | "other" | "epic" | "before" | "after">;
type Kind = Exclude<Moment["kind"], "mark">;
type Counts = Record<Kind, [one: string, several: string]>;

/** Such as `, after a save and 2 crossbars`. */
function listed(word: string, found: Kind[] | undefined, counts: Counts, and: string): string {
  // The game does not say what a highlight was.
  const kinds = [...new Set(found)].filter((kind) => kind !== "highlight");
  const parts = kinds.map((kind) => {
    const count = found?.filter((other) => other === kind).length ?? 0;
    return count === 1 ? counts[kind][0] : `${count} ${counts[kind][1]}`;
  });
  const last = parts.pop();
  if (!last) return "";
  return `, ${word} ${parts.length ? `${parts.join(", ")} ${and} ` : ""}${last}`;
}

const enCounts: Counts = {
  goal: ["a goal", "goals"],
  save: ["a save", "saves"],
  shot: ["a shot", "shots"],
  crossbar: ["a crossbar", "crossbars"],
  demolition: ["a demolition", "demolitions"],
  highlight: ["a highlight", "highlights"],
};
const frCounts: Counts = {
  goal: ["un but", "buts"],
  save: ["un arrêt", "arrêts"],
  shot: ["un tir cadré", "tirs cadrés"],
  crossbar: ["une barre", "barres"],
  demolition: ["une démolition", "démolitions"],
  highlight: ["un temps fort", "temps forts"],
};

const en = {
  camera: "Camera",
  match: "Match",
  replay: "Replay",
  target: "Controlled PC",
  thisPc: "This PC",
  otherPc: "Another PC",
  ball: "Ball",
  space: "Space",
  pause: "Pause",
  confirmPause: "Confirm the pause",
  resume: "Resume",
  showHud: "Show the HUD",
  hideHud: "Hide the HUD",
  autoHud: "Hide it at each match",
  openReplay: "Open a replay",
  mark: "Mark this moment",
  leadBefore: "Go back to",
  leadAfter: "seconds before each moment",
  highlights: "Show saves, shots and other moments",
  close: "Close",
  leavesMatch: "Opening a replay leaves the current match.",
  noReplay: "No replay found. The game only creates files for the replays you save.",
  search: "Search by name",
  remove: "Remove this mark",
  places: {
    noGame: "Game not connected",
    noMatch: "No match",
    spectator: "Spectating",
    player: "Playing",
    replay: "Replay",
    unknown: "Match open",
  } satisfies Record<Place["kind"], string>,
  ended: "Match over",
  paused: "Paused",
  cameraNote: "The camera only moves for a spectator or in a replay.",
  replayNote: "Open a replay to move through it and slow it down.",
  position: "Position in the replay",
  boost: "Boost",
  failed: (reason: string) => `Not done: ${reason}`,
  propose: "Offer to install Replays there",
  asked: "Request sent. Someone has to accept on that PC.",
  problems: {
    offline: (pc: string) => `${pc} is not connected.`,
    missing: (pc: string) => `The Replays plugin is missing on ${pc}, or is too old.`,
    refused: (pc: string) => `${pc} does not share its replays yet.`,
    commands: (pc: string) => `${pc} takes no commands from here.`,
  } satisfies Record<Problem, (pc: string) => string>,
  tell(moment: Told): string {
    return (
      en.tellAlone(moment) +
      listed("after", moment.before, enCounts, "and") +
      listed("then", moment.after, enCounts, "and")
    );
  },
  tellAlone({ kind, player, other, epic }: Told): string {
    const names = {
      goal: "Goal",
      save: epic ? "Epic save" : "Save",
      shot: "Shot",
      crossbar: "Crossbar",
      demolition: "Demolition",
      highlight: "Highlight",
      mark: "Mark",
    };
    const by = player ? `${names[kind]} by ${player}` : names[kind];
    if (!other) return by;
    if (kind === "goal") return `${by}, pass from ${other}`;
    if (kind === "save") return `${by} on a shot by ${other}`;
    return player ? `${player} demolished ${other}` : `${other} was demolished`;
  },
  views: {
    PlayerView: "Player's view",
    SoftAttach: "Loosely attached",
    HardAttach: "Attached",
    AutoCam: "Automatic",
    Camera_Director: "Director",
    Fly: "Free",
  },
};

const fr: typeof en = {
  camera: "Caméra",
  match: "Match",
  replay: "Replay",
  target: "PC contrôlé",
  thisPc: "Ce PC",
  otherPc: "Un autre PC",
  ball: "Ballon",
  space: "Espace",
  pause: "Pause",
  confirmPause: "Confirmer la pause",
  resume: "Reprendre",
  showHud: "Afficher le HUD",
  hideHud: "Masquer le HUD",
  autoHud: "Le masquer à chaque match",
  openReplay: "Ouvrir un replay",
  mark: "Marquer ce moment",
  leadBefore: "Revenir",
  leadAfter: "secondes avant chaque moment",
  highlights: "Afficher aussi les arrêts, les tirs et le reste",
  close: "Fermer",
  leavesMatch: "Ouvrir un replay quitte le match en cours.",
  noReplay: "Aucun replay trouvé. Le jeu crée un fichier seulement pour les replays enregistrés.",
  search: "Chercher par nom",
  remove: "Retirer ce repère",
  places: {
    noGame: "Jeu non connecté",
    noMatch: "Aucun match",
    spectator: "Spectateur",
    player: "En jeu",
    replay: "Replay",
    unknown: "Match ouvert",
  },
  ended: "Match terminé",
  paused: "En pause",
  cameraNote: "La caméra se déplace seulement en spectateur ou dans un replay.",
  replayNote: "Ouvrir un replay permet de s’y déplacer et de le ralentir.",
  position: "Position dans le replay",
  boost: "Boost",
  failed: (reason) => `Action impossible : ${reason}`,
  propose: "Proposer d’y installer Replays",
  asked: "Demande envoyée. Quelqu’un doit accepter sur ce PC.",
  problems: {
    offline: (pc) => `${pc} n’est pas connecté.`,
    missing: (pc) => `Le plugin Replays manque sur ${pc}, ou il est trop ancien.`,
    refused: (pc) => `${pc} ne partage pas encore ses replays.`,
    commands: (pc) => `${pc} n’accepte pas les commandes d’ici.`,
  },
  tell(moment) {
    return (
      fr.tellAlone(moment) +
      listed("après", moment.before, frCounts, "et") +
      listed("puis", moment.after, frCounts, "et")
    );
  },
  tellAlone({ kind, player, other, epic }) {
    const names = {
      goal: "But",
      save: epic ? "Sauvetage miraculeux" : "Arrêt",
      shot: "Tir cadré",
      crossbar: "Barre",
      demolition: "Démolition",
      highlight: "Temps fort",
      mark: "Repère",
    };
    const by = player ? `${names[kind]} de ${player}` : names[kind];
    if (!other) return by;
    if (kind === "goal") return `${by}, passe décisive de ${other}`;
    if (kind === "save") return `${by} sur un tir de ${other}`;
    return player ? `${player} a démoli ${other}` : `${other} a été démoli`;
  },
  views: {
    PlayerView: "Vue du joueur",
    SoftAttach: "Attachée souple",
    HardAttach: "Attachée fixe",
    AutoCam: "Automatique",
    Camera_Director: "Réalisateur",
    Fly: "Libre",
  },
};

/** The app gives its own language, which is not always the one of the computer. */
const asked = new URLSearchParams(location.search).get("language") ?? navigator.language;
export const language = asked.toLowerCase().startsWith("fr") ? "fr" : "en";
export const text = language === "fr" ? fr : en;

export function translatePage(): void {
  document.documentElement.lang = language;
  for (const element of document.querySelectorAll<HTMLElement>("[data-text]")) {
    const value = text[element.dataset.text as keyof typeof en];
    if (typeof value === "string") {
      element.textContent = value;
    }
  }
}
