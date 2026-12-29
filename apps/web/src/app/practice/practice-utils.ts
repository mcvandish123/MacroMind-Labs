import type { PracticeSeries } from "@/services/api";

export function seriesLabel(series: PracticeSeries): string {
  const date = series.scheduled_start
    ? new Date(series.scheduled_start).toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" })
    : null;
  return [
    `${series.team_a.name} vs ${series.team_b.name}`,
    series.event,
    series.best_of ? `Bo${series.best_of}` : null,
    date,
  ]
    .filter(Boolean)
    .join(" · ");
}

// Messages the backend writes for developers, in words for a coach.
const PLAIN_MESSAGES: Record<string, string> = {
  "DATABASE_URL is not set.": "The server is not connected to the match data yet. This needs to be set up first.",
  "The GRID database could not be read.": "The match data could not be read. Try again in a moment.",
};

/** Turns a failed API call into a sentence a coach can read. */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : "";
  const match = /^API (\d+): ([\s\S]*)$/.exec(text);
  // fetch reports a failed connection as a TypeError; anything else already has a readable message.
  if (!match) return text && !(error instanceof TypeError) ? text : "The MacroMind server could not be reached.";
  try {
    const detail = (JSON.parse(match[2]) as { detail?: unknown }).detail;
    if (typeof detail === "string") return PLAIN_MESSAGES[detail] ?? detail;
  } catch {
    // Not JSON: use a general message below.
  }
  return Number(match[1]) < 500
    ? "The server did not accept this request. Check your choices and try again."
    : "Something went wrong on the server. Try again in a moment.";
}
