/**
 * The bar of Cast at the top of the Analysis page of Replays. It has the keys of the
 * Stream Deck, which already say what each one can do now.
 *
 * It acts on the PC whose match or replay the page shows. The one chosen in the panel
 * of Cast stays as it is.
 */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, type Bars, type Target } from "./contract.ts";
import type { Look } from "./keys.ts";
import { REPLAYS } from "./replays.ts";

interface Given {
  host: HTMLElement;
  /** With the rights of this plugin. */
  baking: Pick<Baking, "call" | "watch">;
  language: string;
}

const GROUPS = [
  ["pause", "back", "forward", "slower", "faster", "hud"],
  ["ball", "director", "blue1", "blue2", "blue3", "blue4", "orange1", "orange2", "orange3", "orange4"],
];
const REPLAY_ONLY = ["back", "forward", "slower", "faster"];
const CONFIRM_MS = 3000;
/** Their words change, and the keys after them must not move. */
const WIDTHS: Record<string, string> = { pause: "7.5em", hud: "9em" };

export default function showBar({ host, baking, language }: Given): () => void {
  const words =
    language === "fr"
      ? { hud: "HUD", confirm: "Confirmer la pause", camera: "Caméra", pc: "Commande", thisPc: "ce PC" }
      : { hud: "HUD", confirm: "Confirm the pause", camera: "Camera", pc: "Controls", thisPc: "this PC" };
  const say = (text: Look["title"]) =>
    typeof text === "string" ? text : language === "fr" ? text.fr : text.en;

  let bars: Bars = {};
  let pcs: Target["pcs"] = [];
  let source: string | null = null;
  let looks: Record<string, Look | null> = {};
  let replay = false;
  let confirming = 0;
  const problem = document.createElement("span");
  problem.setAttribute("role", "status");
  problem.style.color = "var(--bad)";

  const buttons = new Map<string, HTMLButtonElement>();
  for (const [index, keys] of GROUPS.entries()) {
    const group = document.createElement("div");
    group.className = "buttons";
    group.style.alignItems = "center";
    if (index === 1) group.append(words.camera);
    for (const key of keys) {
      const button = document.createElement("button");
      button.hidden = true;
      button.style.minWidth = WIDTHS[key] ?? "";
      button.onclick = () => void press(key);
      buttons.set(key, button);
      group.append(button);
    }
    host.append(group);
  }
  const pc = document.createElement("span");
  host.append(pc, problem);

  async function press(key: string): Promise<void> {
    if (source === null) return;
    // Pausing a live match by mistake is seen by everyone, so it takes two presses.
    if (key === "pause" && !replay && !looks.pause?.lit && !confirming) {
      confirming = window.setTimeout(stopConfirming, CONFIRM_MS);
      show();
      return;
    }
    stopConfirming();
    try {
      await baking.call(`${CONTRACT}/pressKey`, { key, source });
      problem.textContent = "";
    } catch (error) {
      problem.textContent = error instanceof Error ? error.message : String(error);
    }
  }

  function stopConfirming(): void {
    clearTimeout(confirming);
    confirming = 0;
    show();
  }

  function show(): void {
    for (const [key, button] of buttons) {
      const look = looks[key];
      // Places without a player are only of use on a Stream Deck.
      const empty = /\d$/.test(key) && !looks.pause;
      button.hidden = !look || empty || (REPLAY_ONLY.includes(key) && !replay);
      if (!look) continue;
      const title = say(look.title);
      const label = key === "pause" && confirming ? words.confirm : key === "hud" ? `${title} HUD` : title;
      // Safari loses a click when the text under it is replaced before the button is released.
      if (button.textContent !== label) button.textContent = label;
      button.disabled = look.disabled ?? false;
      button.setAttribute("aria-pressed", String(look.lit ?? false));
      // Replays has had colours made for words since 1.16.
      const color = key.startsWith("blue") ? "var(--blue-text, var(--blue))" : "var(--orange-text, var(--orange))";
      if (/\d$/.test(key) && !look.lit) button.style.color = color;
      else button.style.color = "";
    }
  }

  function update(): void {
    const bar = source === null ? undefined : bars[source];
    looks = bar?.keys ?? {};
    replay = bar?.replay ?? false;
    const name = pcs.find((other) => other.source === source)?.name || words.thisPc;
    pc.textContent = bar && pcs.length > 1 ? `${words.pc} : ${name}` : "";
    show();
  }

  const stops = [
    baking.watch<Bars>(`${CONTRACT}/bars`, (next) => {
      bars = next;
      update();
    }),
    baking.watch<Target>(`${CONTRACT}/target`, (next) => {
      pcs = next.pcs;
      update();
    }),
    baking.watch<{ source: string }>(`${REPLAYS}/shown`, (next) => {
      if (next.source === source) return;
      source = next.source;
      problem.textContent = "";
      // The first press was about the other PC.
      stopConfirming();
      update();
    }),
  ];
  return () => {
    clearTimeout(confirming);
    for (const stop of stops) stop();
  };
}
