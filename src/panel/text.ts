/** The words of the panel, in the language of the computer. */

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
  leadAfter: "seconds before a goal",
  close: "Close",
  leavesMatch: "Opening a replay leaves the current match.",
  noReplay: "No replay found. The game only creates files for the replays you save.",
  otherFolder: "Look in this folder too",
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
  goal: "Goal",
  goalBy: (player: string) => `Goal by ${player}`,
  markName: "Mark",
  position: "Position in the replay",
  boost: "Boost",
  failed: (reason: string) => `Not done: ${reason}`,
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
  leadAfter: "secondes avant un but",
  close: "Fermer",
  leavesMatch: "Ouvrir un replay quitte le match en cours.",
  noReplay: "Aucun replay trouvé. Le jeu crée un fichier seulement pour les replays enregistrés.",
  otherFolder: "Chercher aussi dans ce dossier",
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
  goal: "But",
  goalBy: (player) => `But de ${player}`,
  markName: "Repère",
  position: "Position dans le replay",
  boost: "Boost",
  failed: (reason) => `Action impossible : ${reason}`,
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
