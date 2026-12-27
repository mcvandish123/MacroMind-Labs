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

/** Turns a failed API call into a sentence a coach can read. */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : "";
  const match = /^API (\d+): ([\s\S]*)$/.exec(text);
  if (!match) return "The MacroMind server could not be reached.";
  try {
    const detail = (JSON.parse(match[2]) as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
  } catch {
    // Not JSON: use the general message below.
  }
  return `The server returned an error (${match[1]}).`;
}
