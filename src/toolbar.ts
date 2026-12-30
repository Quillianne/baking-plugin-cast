/**
 * The bar of Cast at the top of the Analysis page of Replays. It has the keys of the
 * Stream Deck, which already say what each one can do now.
 */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, type CastState, type Target } from "./contract.ts";
import type { Look } from "./keys.ts";

interface Given {
  host: HTMLElement;
  /** With the rights of this plugin. */
  baking: Pick<Baking, "call" | "watch">;
  language: string;
}

const GROUPS = [
  ["pause", "back", "forward", "slower", "faster", "hud"],
  ["ball", "blue1", "blue2", "blue3", "blue4", "orange1", "orange2", "orange3", "orange4"],
];
const REPLAY_ONLY = ["back", "forward", "slower", "faster"];
const CONFIRM_MS = 3000;

export default function showBar({ host, baking, language }: Given): () => void {
  const words =
    language === "fr"
      ? { hud: "HUD", confirm: "Confirmer la pause", camera: "Caméra", pc: "Commande" }
      : { hud: "HUD", confirm: "Confirm the pause", camera: "Camera", pc: "Controls" };
  const say = (text: Look["title"]) =>
    typeof text === "string" ? text : language === "fr" ? text.fr : text.en;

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
      button.onclick = () => void press(key);
      buttons.set(key, button);
      group.append(button);
    }
    host.append(group);
  }
  const pc = document.createElement("span");
  host.append(pc, problem);

  async function press(key: string): Promise<void> {
    // Pausing a live match by mistake is seen by everyone, so it takes two presses.
    if (key === "pause" && !replay && !looks.pause?.lit && !confirming) {
      confirming = window.setTimeout(stopConfirming, CONFIRM_MS);
      show();
      return;
    }
    stopConfirming();
    try {
      await baking.call(`${CONTRACT}/pressKey`, { key });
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
      button.textContent =
        key === "pause" && confirming ? words.confirm : key === "hud" ? `${title} HUD` : title;
      button.disabled = look.disabled ?? false;
      button.setAttribute("aria-pressed", String(look.lit ?? false));
      const color = key.startsWith("blue") ? "var(--blue)" : "var(--orange)";
      if (/\d$/.test(key) && !look.lit) button.style.color = color;
      else button.style.color = "";
    }
  }

  const stops = [
    baking.watch<Record<string, Look | null>>(`${CONTRACT}/keys`, (next) => {
      looks = next;
      show();
    }),
    baking.watch<CastState>(`${CONTRACT}/state`, (next) => {
      replay = next.replay;
      show();
    }),
    // It may not be the PC whose match the page shows.
    baking.watch<Target>(`${CONTRACT}/target`, ({ source, pcs }) => {
      const name = pcs.find((other) => other.source === source)?.name;
      pc.textContent = name ? `${words.pc} : ${name}` : "";
    }),
  ];
  return () => {
    clearTimeout(confirming);
    for (const stop of stops) stop();
  };
}
