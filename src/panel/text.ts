/** The words of the panel, in the language of the computer. */

import type { Moment } from "../contract.ts";
import type { Problem } from "../replays.ts";

type Told = Pick<Moment, "kind" | "player" | "other" | "epic">;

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
  noGame: "Rocket League is not connected",
  noMatch: "No match",
  watching: "Spectating",
  playing: "Playing",
  inReplay: "Watching a replay",
  open: "Match open",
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
  tell({ kind, player, other, epic }: Told): string {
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
  ball: "Balle",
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
  noGame: "Rocket League n’est pas connecté",
  noMatch: "Aucun match",
  watching: "En spectateur",
  playing: "En jeu",
  inReplay: "Dans un replay",
  open: "Match ouvert",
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
  tell({ kind, player, other, epic }) {
    const names = {
      goal: "But",
      save: epic ? "Arrêt épique" : "Arrêt",
      shot: "Tir",
      crossbar: "Barre",
      demolition: "Démolition",
      highlight: "Temps fort",
      mark: "Repère",
    };
    const by = player ? `${names[kind]} de ${player}` : names[kind];
    if (!other) return by;
    if (kind === "goal") return `${by}, passe de ${other}`;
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

const french = navigator.language.toLowerCase().startsWith("fr");
export const text = french ? fr : en;

export function translatePage(): void {
  document.documentElement.lang = french ? "fr" : "en";
  for (const element of document.querySelectorAll<HTMLElement>("[data-text]")) {
    const value = text[element.dataset.text as keyof typeof en];
    if (typeof value === "string") {
      element.textContent = value;
    }
  }
}
