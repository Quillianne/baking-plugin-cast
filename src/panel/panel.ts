import { connect, type CameraView, type GameState, type Match, type Player } from "@bakingcore/sdk";
import {
  CONTRACT,
  SKIP_SECONDS,
  SPEEDS,
  nextSpeed,
  type CastState,
  type Inputs,
  type Moment,
  type ReplayChoice,
  type Settings,
  type Target,
  type Timeline,
} from "../contract.ts";
import { Stillness } from "./still.ts";
import { text, translatePage } from "./text.ts";

const CONFIRM_MS = 3000;
const PROBLEM_MS = 6000;

translatePage();
const baking = await connect();

let game: GameState | null = null;
/** The PC that the commands go to. */
let target = "local";
let state: CastState = {
  match: false,
  camera: false,
  replay: false,
  hud: null,
  view: null,
  speed: 1,
};
let timeline: Timeline | null = null;
let highlights = true;

function find<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`the page has no #${id}`);
  return element as T;
}

function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  content = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = content;
  return element;
}

function press(button: HTMLElement, pressed: boolean): void {
  button.setAttribute("aria-pressed", String(pressed));
}

// Asking

async function call<K extends keyof Inputs, Output = void>(
  name: K,
  ...[input]: Inputs[K] extends void ? [] : [Inputs[K]]
): Promise<Output | undefined> {
  try {
    return await baking.call<Output>(`${CONTRACT}/${name}`, input);
  } catch (error) {
    showProblem(text.failed(error instanceof Error ? error.message : String(error)));
    return undefined;
  }
}

let problemTimer = 0;
function showProblem(problem: string): void {
  find("problem").textContent = problem;
  clearTimeout(problemTimer);
  problemTimer = window.setTimeout(() => (find("problem").textContent = ""), PROBLEM_MS);
}

// Score and situation

function clockText(seconds: number): string {
  const whole = Math.max(Math.floor(seconds), 0);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function situation(match: Match | null, paused: boolean): string {
  if (game?.connection !== "connected") return text.noGame;
  if (!match) return text.noMatch;
  const place = state.replay
    ? text.inReplay
    : { spectator: text.watching, player: text.playing, unknown: text.open }[match.perspective];
  return paused ? `${place} · ${text.paused}` : place;
}

function showScore(match: Match | null): void {
  find("score").hidden = !match;
  if (!match) return;
  for (const [number, id] of ["blue", "orange"].entries()) {
    const team = match.teams.find((team) => team.number === number);
    find(id).textContent = team ? `${team.name} ${team.score}` : "";
    // Kept while the game opens the replay again, when it gives no team.
    if (team?.primaryColor) {
      document.documentElement.style.setProperty(`--team-${number}`, team.primaryColor);
    }
  }
  const { seconds, overtime } = match.clock;
  find("clock").textContent = `${overtime ? "+" : ""}${clockText(seconds)}`;
}

// Camera

const players = new Map<number, HTMLButtonElement>();

/** Buttons are kept from one state to the next, so that a click is never lost. */
function showPlayers(match: Match | null): void {
  const present = match?.players.filter((player) => player.team === 0 || player.team === 1) ?? [];
  for (const [shortcut, button] of players) {
    if (!present.some((player) => player.shortcut === shortcut)) {
      button.remove();
      players.delete(shortcut);
    }
  }
  for (const player of present) {
    const button = players.get(player.shortcut) ?? addPlayer(player);
    const column = find(`players-${player.team}`);
    if (button.parentElement !== column) {
      const next = [...column.children].find(
        (other) => Number((other as HTMLElement).dataset.shortcut) > player.shortcut,
      );
      column.insertBefore(button, next ?? null);
    }
    showPlayer(button, player, match?.target?.shortcut === player.shortcut);
  }
  press(find("ball"), state.camera && match?.target === null);
}

function addPlayer({ shortcut }: Player): HTMLButtonElement {
  const button = create("button", "player");
  button.dataset.shortcut = String(shortcut);
  const key = create("kbd", "", String(shortcut));
  key.hidden = shortcut > 9;
  const boost = create("span", "boost");
  boost.title = text.boost;
  button.append(key, create("span", "name"), boost, create("span", "gauge"));
  button.onclick = () => call("followPlayer", { shortcut });
  players.set(shortcut, button);
  return button;
}

function showPlayer(button: HTMLButtonElement, player: Player, followed: boolean): void {
  const car = "value" in player.car ? player.car.value : null;
  const [name, boost, gauge] = button.querySelectorAll("span");
  if (name) name.textContent = player.name;
  if (boost) boost.textContent = car ? String(Math.round(car.boost)) : "";
  if (gauge) gauge.hidden = !car;
  button.style.setProperty("--boost", `${car?.boost ?? 0}%`);
  button.style.setProperty("--team", teamColor(player.team));
  button.disabled = !state.camera;
  press(button, followed && state.camera);
}

const views = (Object.entries(text.views) as [CameraView, string][]).map(([view, name]) => {
  const button = create("button", "", name);
  button.onclick = () => call("setView", { view });
  find("views").append(button);
  return { view, button };
});
find("ball").onclick = () => call("followBall");

// Pause and HUD

let confirming = 0;

function stopConfirming(): void {
  clearTimeout(confirming);
  confirming = 0;
  showPause();
}

/** Pausing a live match by mistake is seen by everyone, so it takes two presses. */
function pause(): void {
  if (!state.replay && !confirming) {
    confirming = window.setTimeout(stopConfirming, CONFIRM_MS);
    showPause();
    return;
  }
  stopConfirming();
  void call("setPaused", { paused: true });
}

function resume(): void {
  stopConfirming();
  void call("setPaused", { paused: false });
}

const still = new Stillness();

function isPaused(): boolean {
  return still.isPaused(game?.match?.paused ?? false, performance.now());
}

/** Both are always offered, since the game does not always say that it is paused. */
function showPause(): void {
  const paused = isPaused();
  const button = find<HTMLButtonElement>("pause");
  button.disabled = !state.match;
  button.classList.toggle("confirm", confirming !== 0);
  button.textContent = confirming ? text.confirmPause : text.pause;
  press(button, state.match && paused);
  find<HTMLButtonElement>("resume").disabled = !state.match;
  find("situation").textContent = situation(game?.match ?? null, paused);
}

// A replay that stands still sends nothing new.
setInterval(showPause, 250);

find("pause").onclick = pause;
find("resume").onclick = resume;
find("hud-show").onclick = () => call("setHud", { visible: true });
find("hud-hide").onclick = () => call("setHud", { visible: false });
find<HTMLInputElement>("auto-hud").onchange = (event) =>
  call("configure", { hideHud: (event.target as HTMLInputElement).checked });

// Replay

const slider = find<HTMLInputElement>("position");
let sliding = false;
/** Stands in for the length of the replay when its file was not found. */
let furthest = 0;

function length(): number {
  return Math.max(timeline?.seconds ?? furthest, 1);
}

function showTime(seconds: number): void {
  const total = timeline?.seconds;
  find("time").textContent = clockText(seconds) + (total ? ` / ${clockText(total)}` : "");
  slider.setAttribute("aria-valuetext", clockText(seconds));
}

function showPosition(match: Match | null): void {
  const position = match?.replayPosition;
  if (!state.replay || !position) return;
  // The moments are placed by frame, and the time of the game runs ahead of it.
  const seconds =
    position.frame !== null && timeline
      ? position.frame / timeline.framesPerSecond
      : position.seconds;
  if (seconds === null) return;
  if (timeline?.seconds == null && seconds > furthest) {
    furthest = seconds;
    placeMarkers();
  }
  slider.max = String(length());
  if (!sliding) {
    slider.value = String(seconds);
    showTime(seconds);
  }
}

function momentName({ kind, player }: Shown): string {
  if (kind === "mark") return text.markName;
  if (kind === "highlight") return text.highlight;
  return player ? text.goalBy(player) : text.goal;
}

/** Follows the colors of the teams, which may come after the timeline. */
function teamColor(team: number | null): string {
  return team === null ? "" : `var(--team-${team})`;
}

function placeMarkers(): void {
  for (const marker of find("markers").children) {
    const seconds = Number((marker as HTMLElement).dataset.seconds);
    (marker as HTMLElement).style.left = `${Math.min(seconds / length(), 1) * 100}%`;
  }
}

type Shown = Omit<Moment, "kind"> & { kind: Moment["kind"] | "highlight" };

/** What is on the bar and in the list, in order. */
function shownMoments(): Shown[] {
  if (!timeline) return [];
  const kept = highlights ? timeline.highlights : [];
  const extra = kept.map((moment) => ({
    ...moment,
    kind: "highlight" as const,
    player: null,
    team: null,
  }));
  return [...timeline.moments, ...extra].sort((a, b) => a.seconds - b.seconds);
}

function showTimeline(): void {
  const moments = shownMoments();
  find("highlights-label").hidden = !timeline?.highlights.length;
  const markers = moments.map((moment) => {
    const marker = create("button", moment.kind);
    marker.title = `${clockText(moment.seconds)} ${momentName(moment)}`;
    marker.dataset.seconds = String(moment.seconds);
    // The list below offers the same to the keyboard.
    marker.tabIndex = -1;
    marker.setAttribute("aria-hidden", "true");
    marker.style.setProperty("--team", teamColor(moment.team));
    marker.onclick = () => call("goToMoment", { id: moment.id });
    return marker;
  });
  const items = moments.map((moment) => {
    const item = create("li");
    const go = create("button", "go");
    const dot = create("span", `dot ${moment.kind}`);
    dot.style.setProperty("--team", teamColor(moment.team));
    go.append(create("time", "", clockText(moment.seconds)), dot, momentName(moment));
    go.onclick = () => call("goToMoment", { id: moment.id });
    item.append(go);
    if (moment.kind === "mark") {
      const remove = create("button", "", "×");
      remove.title = text.remove;
      remove.setAttribute("aria-label", text.remove);
      remove.onclick = () => call("removeMark", { id: moment.id });
      item.append(remove);
    }
    return item;
  });
  find("markers").replaceChildren(...markers);
  find("moments").replaceChildren(...items);
  placeMarkers();
}

/** Closed until it is asked for, since it tells how the match ends. */
function showResults(): void {
  const players = (timeline?.players ?? []).toSorted(
    (a, b) => a.team - b.team || b.score - a.score,
  );
  find("results").hidden = players.length === 0;
  find("players-results").replaceChildren(
    ...players.map(({ name, team, bot, score, goals, assists, saves, shots }) => {
      const row = create("tr");
      const who = create("th");
      const dot = create("span", "dot");
      dot.style.setProperty("--team", teamColor(team));
      who.scope = "row";
      who.append(dot, bot ? `${name} (${text.bot})` : name);
      const numbers = [score, goals, assists, saves, shots];
      row.append(who, ...numbers.map((value) => create("td", "", String(value))));
      return row;
    }),
  );
}

find<HTMLInputElement>("highlights").onchange = (event) =>
  call("configure", { showHighlights: (event.target as HTMLInputElement).checked });

slider.setAttribute("aria-label", text.position);
slider.oninput = () => {
  sliding = true;
  showTime(slider.valueAsNumber);
};
slider.onchange = async () => {
  await call("seek", { seconds: slider.valueAsNumber });
  sliding = false;
};

const speeds = SPEEDS.map((speed) => {
  const button = create("button", "", `${speed.toLocaleString()}×`);
  button.onclick = () => call("setSpeed", { speed });
  find("speeds").append(button);
  return { speed, button };
});

/** Goes to the next speed of the list, up or down. */
function changeSpeed(step: 1 | -1): void {
  const next = nextSpeed(state.speed, step);
  if (next !== undefined) void call("setSpeed", { speed: next });
}

find("back").onclick = () => call("skip", { seconds: -SKIP_SECONDS });
find("forward").onclick = () => call("skip", { seconds: SKIP_SECONDS });
find("mark").onclick = () => call("addMark");
find<HTMLInputElement>("lead").onchange = (event) => {
  const input = event.target as HTMLInputElement;
  if (input.value !== "" && input.checkValidity()) {
    void call("configure", { leadSeconds: input.valueAsNumber });
  }
};

// Choice of a replay

const picker = find<HTMLDialogElement>("picker");
const search = find<HTMLInputElement>("search");
let choices: ReplayChoice[] = [];

async function listReplays(): Promise<void> {
  let note = text.noReplay;
  try {
    choices = await baking.call<ReplayChoice[]>(`${CONTRACT}/listReplays`);
  } catch (error) {
    choices = [];
    note = text.failed(error instanceof Error ? error.message : String(error));
  }
  find("no-replay").textContent = note;
  // Another PC only opens the replays of its game.
  find("folder-label").hidden = target !== "local";
  showChoices();
}

function showChoices(): void {
  const wanted = search.value.trim().toLowerCase();
  const items = choices
    .filter(({ name }) => name.toLowerCase().includes(wanted))
    .map(({ file, name, savedAt, score }) => {
      const button = create("button");
      const when = new Date(savedAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
      button.append(
        create("span", "name", name),
        create("span", "result", score?.join(" – ") ?? ""),
        create("span", "when", when),
      );
      button.onclick = () => {
        picker.close();
        void call("loadReplay", { file });
      };
      const item = create("li");
      item.append(button);
      return item;
    });
  find("replays").replaceChildren(...items);
  find("no-replay").hidden = choices.length > 0;
  search.hidden = choices.length === 0;
}

search.placeholder = text.search;
search.setAttribute("aria-label", text.search);
search.oninput = showChoices;
find("open").onclick = () => {
  search.value = "";
  picker.showModal();
  void listReplays();
};
find("close").onclick = () => picker.close();
find<HTMLInputElement>("folder").onchange = async (event) => {
  const folder = (event.target as HTMLInputElement).value.trim();
  await call("configure", { replayFolder: folder || null });
  await listReplays();
};

// Keyboard

const keys: Record<string, () => unknown> = {
  b: () => call("followBall"),
  h: () => call("setHud", { visible: state.hud === false }),
  m: () => state.replay && call("addMark"),
  " ": () => state.match && (isPaused() ? resume() : pause()),
  ArrowLeft: () => state.replay && call("skip", { seconds: -SKIP_SECONDS }),
  ArrowRight: () => state.replay && call("skip", { seconds: SKIP_SECONDS }),
  ArrowUp: () => state.replay && changeSpeed(1),
  ArrowDown: () => state.replay && changeSpeed(-1),
};

addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement;
  const typing = target.matches("input:not([type=checkbox]), select");
  const pressing = event.key === " " && target.matches("button, input");
  if (typing || pressing || picker.open || event.ctrlKey || event.altKey || event.metaKey) {
    return;
  }
  // By position, since digits need Shift on some keyboards.
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1];
  const action = digit
    ? () => players.has(Number(digit)) && call("followPlayer", { shortcut: Number(digit) })
    : keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (action) {
    event.preventDefault();
    if (!event.repeat || event.key.startsWith("Arrow")) void action();
  }
});

// After a click, the space bar must pause and not click again.
addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest("button");
  if (event.detail > 0) button?.blur();
});

// Following

function show(): void {
  const match = game?.match ?? null;
  const position = state.replay ? match?.replayPosition : null;
  still.see(position?.frame ?? position?.seconds ?? null, performance.now());
  showScore(match);
  showPlayers(match);
  showPause();
  showPosition(match);
}

function showState(): void {
  find("camera-note").hidden = state.camera;
  find("camera-note").textContent = text.cameraNote;
  find<HTMLButtonElement>("ball").disabled = !state.camera;
  for (const { view, button } of views) {
    button.disabled = !state.camera;
    press(button, state.view === view);
  }
  press(find("hud-show"), state.hud === true);
  press(find("hud-hide"), state.hud === false);
  find("replay").hidden = !state.replay;
  find("replay-note").hidden = state.replay && !timeline?.title;
  find("replay-note").textContent = state.replay ? (timeline?.title ?? "") : text.replayNote;
  find("leaves").hidden = !state.match || state.replay;
  for (const { speed, button } of speeds) {
    press(button, state.speed === speed);
  }
  show();
}

baking.watch<CastState>(`${CONTRACT}/state`, (next) => {
  if (!next.replay) furthest = 0;
  state = next;
  showState();
});
baking.watch<Timeline | null>(`${CONTRACT}/timeline`, (next) => {
  if (next?.title !== timeline?.title) find<HTMLDetailsElement>("results").open = false;
  timeline = next;
  showTimeline();
  showResults();
  showState();
});
baking.watch<Settings>(`${CONTRACT}/settings`, (settings) => {
  const { hideHud, leadSeconds, replayFolder, showHighlights } = settings;
  find<HTMLInputElement>("highlights").checked = showHighlights;
  if (highlights !== showHighlights) {
    highlights = showHighlights;
    showTimeline();
  }
  find<HTMLInputElement>("auto-hud").checked = hideHud;
  find<HTMLInputElement>("lead").value = String(leadSeconds);
  find<HTMLInputElement>("folder").value = replayFolder ?? "";
});
// The game of the PC that the commands go to, whichever match the app shows.
let stopFollowing: (() => void) | undefined;
const pcs = find<HTMLSelectElement>("target");

baking.watch<Target>(`${CONTRACT}/target`, (next) => {
  pcs.replaceChildren(
    ...next.pcs.map(({ source, name }) => {
      const option = create("option", "", source === "local" ? text.thisPc : name || text.otherPc);
      option.value = source;
      return option;
    }),
  );
  pcs.value = next.source;
  find("target-label").hidden = next.pcs.length < 2;
  if (stopFollowing && next.source === target) return;

  target = next.source;
  // What was about to be done was meant for the other game.
  stopConfirming();
  picker.close();
  game = null;
  document.documentElement.style.removeProperty("--team-0");
  document.documentElement.style.removeProperty("--team-1");
  furthest = 0;
  show();
  stopFollowing?.();
  stopFollowing = baking.game.onState(
    (state) => {
      game = state;
      show();
    },
    { source: target, maxRate: 10 },
  );
});
pcs.onchange = async () => {
  await call("setTarget", { source: pcs.value });
  // Refused: the previous one stays.
  pcs.value = target;
  pcs.blur();
};
