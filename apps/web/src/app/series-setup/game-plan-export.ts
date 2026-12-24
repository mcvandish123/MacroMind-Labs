// Builds a one-page game plan (map, timeline, result and notes) and opens the browser's
// print dialog, where the coach can choose "Save as PDF". Nothing leaves the browser.
import type { MapElement, MapScenario, ScenarioRunResult, ScenarioStep, SeriesSetup } from "@/services/api";
import { getChampionArt } from "@/features/champion-assets/champion-assets";

import { mapPngDataUrl } from "./map-export";
import { formatClock, GAME_TYPE_OPTIONS, ROLE_SHORT, teamName } from "./setup-state";

export type GamePlan = {
  series: SeriesSetup;
  scenario: MapScenario;
  name: string;
  elements: MapElement[];
  steps: ScenarioStep[];
  result: ScenarioRunResult | null;
  scenarioNotes: string;
  /** Game 0 is the whole series. Empty notes are left out. */
  seriesNotes: { title: string; notes: string }[];
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function notesBlock(title: string, notes: string): string {
  if (!notes.trim()) return "";
  const lines = notes
    .split("\n")
    .map((line) => {
      const check = line.match(/^\s*- \[( |x|X)\] (.*)$/);
      return check ? `<div>${check[1] === " " ? "☐" : "☑"} ${escapeHtml(check[2])}</div>` : `<div>${escapeHtml(line) || "&nbsp;"}</div>`;
    })
    .join("");
  return `<section><h2>${escapeHtml(title)}</h2><div class="notes">${lines}</div></section>`;
}

function lineup(plan: GamePlan): string {
  const rows = (["team_a", "team_b"] as const).map((team) => {
    const champions = plan.elements
      .filter((element) => element.kind === "champion" && element.team === team)
      .map((element) => {
        const art = element.champion ? getChampionArt(element.champion) : null;
        return `${ROLE_SHORT[element.role ?? "mid"]}${art ? ` ${escapeHtml(art.displayName)}` : ""}`;
      });
    return champions.length ? `<div><b>${escapeHtml(teamName(plan.series, team))}:</b> ${champions.join(" · ")}</div>` : "";
  });
  return rows.join("");
}

export async function openGamePlan(plan: GamePlan, svg: SVGSVGElement): Promise<void> {
  // Open the window first, while the click still counts as a user action (popup blockers).
  const win = window.open("", "_blank");
  if (!win) throw new Error("Allow pop-ups for this site to export the game plan.");
  win.document.title = "Preparing game plan…";
  try {
    const map = await mapPngDataUrl(svg);
    const phase = GAME_TYPE_OPTIONS.find((option) => option.value === plan.scenario.game_type)?.label ?? "";
    const pins = plan.elements.filter((element) => element.kind === "note" && element.label?.trim());
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(`${plan.series.blue_team} vs ${plan.series.red_team} – ${plan.name}`)}</title>
<style>
  body { font: 12px/1.45 Arial, Helvetica, sans-serif; color: #111; margin: 24px; }
  h1 { font-size: 20px; margin: 0; } h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; margin: 14px 0 4px; border-bottom: 1px solid #ccc; }
  .meta { color: #555; margin: 2px 0 12px; } .grid { display: grid; grid-template-columns: 340px 1fr; gap: 18px; }
  img { width: 340px; height: 340px; border: 1px solid #999; } .notes div { white-space: pre-wrap; } ol { padding-left: 18px; margin: 0; }
  section { break-inside: avoid; } @page { margin: 12mm; }
</style></head><body>
<h1>${escapeHtml(plan.series.blue_team)} vs ${escapeHtml(plan.series.red_team)} — ${escapeHtml(plan.name)}</h1>
<p class="meta">Best of ${plan.series.best_of}${plan.series.fearless ? " · Fearless" : ""} · ${escapeHtml(phase)} · Exported ${escapeHtml(new Date().toLocaleString())}</p>
<div class="grid"><div><img alt="Scenario map" src="${map}">${lineup(plan)}</div><div>
${plan.result ? `<section><h2>Last run</h2><div><b>${escapeHtml(plan.result.headline)}</b></div><div>${escapeHtml(plan.result.summary)}</div><div class="meta">${escapeHtml(plan.result.disclaimer)}</div></section>` : ""}
${plan.steps.length ? `<section><h2>Timeline</h2><ol>${plan.steps.map((step) => `<li><b>${formatClock(step.time)}</b> ${escapeHtml(step.label)}</li>`).join("")}</ol></section>` : ""}
${pins.length ? `<section><h2>Map notes</h2><ol>${pins.map((pin) => `<li>${escapeHtml(pin.label ?? "")}</li>`).join("")}</ol></section>` : ""}
${notesBlock("Scenario notes", plan.scenarioNotes)}
</div></div>
${plan.seriesNotes.map((entry) => notesBlock(entry.title, entry.notes)).join("")}
<p class="meta">Map: Riot Games Data Dragon. MacroMind isn't endorsed by Riot Games.</p>
</body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    const image = win.document.querySelector("img");
    const print = () => {
      win.focus();
      win.print();
    };
    if (image && !image.complete) image.addEventListener("load", print, { once: true });
    else print();
  } catch (error) {
    win.close();
    throw error;
  }
}
