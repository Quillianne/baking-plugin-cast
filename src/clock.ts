/** Writes the times as the players saw them, on the clock of the match. */

import type { Timeline } from "./contract.ts";

/** `+0:32` in overtime. Without the clock, the time since the start. */
export function clockAt(timeline: Pick<Timeline, "clock"> | null, seconds: number): string {
  const clock = timeline?.clock;
  const tick = clock?.findLast(([at]) => at <= seconds) ?? clock?.[0];
  return tick ? clockText(tick[1], tick[2]) : clockText(seconds);
}

export function clockText(seconds: number, overtime = false): string {
  const whole = Math.max(Math.floor(seconds), 0);
  const time = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  return overtime ? `+${time}` : time;
}
