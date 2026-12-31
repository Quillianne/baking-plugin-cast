import { connect, type CameraView, type GameState, type Match, type Player } from "@bakingcore/sdk";
import {
  CONTRACT,
  SKIP_SECONDS,
  SPEEDS,
  nextSpeed,
  type Bars,
  type CastState,
  type Inputs,
  type Moment,
  type Settings,
  type Target,
  type Timeline,
} from "../contract.ts";
import { clockAt, clockText } from "../clock.ts";
import { REPLAYS, type Answer, type Problem, type ReplayInfo } from "../replays.ts";
import { placeOf } from "./place.ts";
import { Stillness } from "./still.ts";
import { teamColors } from "./teams.ts";
import { language, text, translatePage } from "./text.ts";

const CONFIRM_MS = 3000;
const PROBLEM_MS = 6000;

translatePage();
const baking = await connect();

/** The game of each PC. */
const games = new Map<string, GameState>();
/** Tells for each PC whether its replay is paused. */
const stills = new Map<string, Stillness>();
/** Which PCs are in a replay, as the plugin knows it. */
let bars: Bars = {};
/** The PC that the commands go to, whichever match the app shows. */
let target: string | null = null;
let pcs: Target["pcs"] = [];
/** The game of that PC. */
let game: GameState | undefined;
let state: CastState = {
  match: false,
  camera: false,
  wanted: null,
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

/** Safari loses a click when the text under it is replaced before the button is released. */
function say(element: HTMLElement, content: string): void {
  if (element.textContent !== content) element.textContent = content;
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

// What a PC is doing

function isReplay(source: string): boolean {
  return source === target ? state.replay : (bars[source]?.replay ?? false);
}

function situation(source: string): string {
  const { kind, who, ball, paused, ended } = placeOf(
    games.get(source),
    isReplay(source),
    isPaused(source),
  );
  const place = ended ? text.ended : text.places[kind];
  const more = paused ? text.paused : ended ? null : ball ? text.ball : who;
  return more ? `${place} · ${more}` : place;
}

// Choice of the PC

const cards = new Map<string, HTMLButtonElement>();

function nameOf(source: string): string {
  if (source === "local") return text.thisPc;
  return pcs.find((pc) => pc.source === source)?.name || text.otherPc;
}

/** Kept from one state to the next, like the players, so that a click is never lost. */
function showCards(): void {
  const list = find("pcs");
  list.hidden = pcs.length < 2;
  // The card of the controlled PC says it already.
  find("situation").hidden = pcs.length > 1;
  for (const [source, card] of cards) {
    if (!pcs.some((pc) => pc.source === source)) {
      card.remove();
      cards.delete(source);
    }
  }
  for (const [index, { source }] of pcs.entries()) {
    const card = cards.get(source) ?? addCard(source);
    // The title of the list comes first.
    if (list.children[index + 1] !== card) list.insertBefore(card, list.children[index + 1] ?? null);
    showCard(card, source);
  }
}

function addCard(source: string): HTMLButtonElement {
  const card = create("button", "pc");
  const score = create("span", "mini");
  score.append(create("span", "side"), create("span", "time"), create("span", "side"));
  card.append(create("strong"), create("span", "doing"), score);
  card.onclick = () => source !== target && call("setTarget", { source });
  cards.set(source, card);
  return card;
}

function showCard(card: HTMLButtonElement, source: string): void {
  press(card, source === target);
  const [name, doing, score] = card.children as unknown as HTMLElement[];
  if (!name || !doing || !score) return;
  say(name, nameOf(source));
  say(doing, situation(source));
  card.title = `${name.textContent}\n${doing.textContent}`;
  const match = games.get(source)?.match;
  score.hidden = !match;
  if (!match) return;
  const [blue, time, orange] = score.children as unknown as HTMLElement[];
  for (const [number, side] of [blue, orange].entries()) {
    const team = match.teams.find((team) => team.number === number);
    if (!side) continue;
    say(side, String(team?.score ?? 0));
    const colors = team?.primaryColor ? teamColors(team.primaryColor) : null;
    side.style.background = colors?.ground ?? "";
    side.style.color = colors?.text ?? "";
  }
  if (time) say(time, clockText(match.clock.seconds, match.clock.overtime));
}

// Score

function showScore(match: Match | null): void {
  find("score").hidden = !match;
  if (!match) return;
  for (const [number, id] of ["blue", "orange"].entries()) {
    const team = match.teams.find((team) => team.number === number);
    const [name, score] = find(id).children;
    if (name) name.textContent = team?.name ?? "";
    if (score) score.textContent = team ? String(team.score) : "";
    // Kept while the game opens the replay again, when it gives no team.
    if (team?.primaryColor) {
      const { ground, text } = teamColors(team.primaryColor);
      document.documentElement.style.setProperty(`--team-${number}`, ground);
      document.documentElement.style.setProperty(`--on-team-${number}`, text);
    }
  }
  const { seconds, overtime } = match.clock;
  find("clock").textContent = clockText(seconds, overtime);
}

// Camera

const players = new Map<number, HTMLButtonElement>();
/** While the game opens a replay again, some players are missing for a moment. */
const BACK_MS = 3000;
let missingSince: number | null = null;

/** Buttons are kept from one state to the next, so that a click is never lost. */
function showPlayers(match: Match | null): void {
  const present = match?.players.filter(({ team, name }) => name !== "" && (team === 0 || team === 1)) ?? [];
  if (state.camera && present.length < players.size) {
    missingSince ??= performance.now();
    if (performance.now() - missingSince < BACK_MS) return;
  }
  missingSince = null;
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
    showPlayer(button, player, (state.wanted ?? match?.target?.shortcut) === player.shortcut);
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
  if (name) say(name, player.name);
  if (boost) say(boost, car ? String(Math.round(car.boost)) : "");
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

function isPaused(source = target): boolean {
  if (source === null) return false;
  const paused = games.get(source)?.match?.paused ?? false;
  return stills.get(source)?.isPaused(paused, performance.now()) ?? paused;
}

/** Both are always offered, since the game does not always say that it is paused. */
function showPause(): void {
  const paused = isPaused();
  const button = find<HTMLButtonElement>("pause");
  button.disabled = !state.match;
  button.classList.toggle("confirm", confirming !== 0);
  say(button, confirming ? text.confirmPause : text.pause);
  press(button, state.match && paused);
  find<HTMLButtonElement>("resume").disabled = !state.match;
  say(find("situation"), situation(target ?? "local"));
}

// A replay that stands still sends nothing new.
setInterval(show, 250);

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

/** On the clock of the match. */
const timeOf = (seconds: number) => clockAt(timeline, seconds);

function showTime(seconds: number): void {
  // A clock that goes down says by itself how much is left.
  const total = timeline?.clock ? null : timeline?.seconds;
  find("time").textContent = timeOf(seconds) + (total ? ` / ${timeOf(total)}` : "");
  slider.setAttribute("aria-valuetext", timeOf(seconds));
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

/** What is on the bar and in the list, in order. */
function shownMoments(): Moment[] {
  const moments = timeline?.moments ?? [];
  return highlights
    ? moments
    : moments.filter(({ kind }) => kind === "goal" || kind === "mark");
}

function showTimeline(): void {
  const moments = shownMoments();
  find("highlights-label").hidden = !timeline?.moments.some(
    ({ kind }) => kind !== "goal" && kind !== "mark",
  );
  const markers = moments.map((moment) => {
    const marker = create("button", moment.kind);
    marker.title = `${timeOf(moment.seconds)} ${text.tell(moment)}`;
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
    go.append(create("time", "", timeOf(moment.seconds)), dot, text.tell(moment));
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
  const button = create("button", "", `${speed.toLocaleString(language)}×`);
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
let choices: ReplayInfo[] = [];

/** The Replays plugin reads the files, on the PC of the game. */
async function ask<T>(name: string, input: object): Promise<Answer<T> | string> {
  const params = { source: target, ...input };
  return baking
    .call<Answer<T>>(`${REPLAYS}/${name}`, params, { timeoutMs: 40_000 })
    .catch((error: Error) => text.failed(error.message));
}

function explain(problem: Problem): string {
  return text.problems[problem](nameOf(target ?? "local"));
}

async function listReplays(): Promise<void> {
  const answer = await ask<ReplayInfo[]>("list", {});
  const problem = typeof answer === "string" ? null : answer.problem;
  choices = typeof answer === "string" ? [] : (answer.value ?? []);
  find("no-replay").textContent =
    typeof answer === "string" ? answer : problem ? explain(problem) : text.noReplay;
  find("propose").hidden = problem !== "missing" && problem !== "refused";
  showChoices();
}

function showChoices(): void {
  const wanted = search.value.trim().toLowerCase();
  const items = choices
    .filter(({ title, name }) => (title ?? name).toLowerCase().includes(wanted))
    .map(({ name, title, savedAt, score }) => {
      const button = create("button");
      const when = new Date(savedAt).toLocaleString(language, {
        dateStyle: "medium",
        timeStyle: "short",
      });
      button.append(
        create("span", "name", title ?? name),
        create("span", "result", score?.join(" – ") ?? ""),
        create("span", "when", when),
      );
      button.onclick = async () => {
        picker.close();
        // The picker already said that this leaves the match.
        const answer = await ask("open", { name, evenPlaying: true });
        if (typeof answer === "string") showProblem(answer);
        else if (answer.problem) showProblem(explain(answer.problem));
      };
      const item = create("li");
      item.append(button);
      return item;
    });
  find("replays").replaceChildren(...items);
  find("no-replay").hidden = choices.length > 0;
  search.hidden = choices.length === 0;
}

find("propose").onclick = async () => {
  const answer = await ask("propose", {});
  const problem = typeof answer === "string" ? answer : answer.problem && explain(answer.problem);
  find("no-replay").textContent = problem ?? text.asked;
  find("propose").hidden = true;
};

search.placeholder = text.search;
search.setAttribute("aria-label", text.search);
search.oninput = showChoices;
find("open").onclick = () => {
  search.value = "";
  picker.showModal();
  void listReplays();
};
find("close").onclick = () => picker.close();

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
  const typing = target.matches("input:not([type=checkbox])");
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
  for (const { source } of pcs) {
    const position = isReplay(source) ? games.get(source)?.match?.replayPosition : null;
    let still = stills.get(source);
    if (!still) stills.set(source, (still = new Stillness()));
    still.see(position?.frame ?? position?.seconds ?? null, performance.now());
  }
  showCards();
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
  timeline = next;
  showTimeline();
  showState();
});
baking.watch<Settings>(`${CONTRACT}/settings`, (settings) => {
  const { hideHud, leadSeconds, showHighlights } = settings;
  find<HTMLInputElement>("highlights").checked = showHighlights;
  if (highlights !== showHighlights) {
    highlights = showHighlights;
    showTimeline();
  }
  find<HTMLInputElement>("auto-hud").checked = hideHud;
  find<HTMLInputElement>("lead").value = String(leadSeconds);
});
baking.watch<Bars>(`${CONTRACT}/bars`, (next) => {
  bars = next;
  show();
});
baking.watch<Target>(`${CONTRACT}/target`, (next) => {
  pcs = next.pcs;
  if (next.source !== target) {
    target = next.source;
    // What was about to be done was meant for the other game.
    stopConfirming();
    picker.close();
    for (const name of ["--team-0", "--team-1", "--on-team-0", "--on-team-1"]) {
      document.documentElement.style.removeProperty(name);
    }
    furthest = 0;
    // Those of the other game leave at once.
    for (const button of players.values()) button.remove();
    players.clear();
  }
  game = games.get(target);
  show();
});
baking.game.onState(
  (state, source) => {
    games.set(source, state);
    if (source === target) game = state;
    show();
  },
  { source: "all", maxRate: 10 },
);
