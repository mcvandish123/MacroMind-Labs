// Links Series Setup to the rest of the app: champions from the Series Planner draft,
// and the opponent's lane tendencies from the team pools (aggregates the backend serves).
import type { ChampionCatalogItem, DraftAction, MapElement, MapRole, PlannerDraft, TeamId, TeamPools } from "@/services/api";
import { getChampionArt } from "@/features/champion-assets/champion-assets";

import type { MapOverlayLabel } from "./components/MapEditor";

const DRAFT_ROLE_TO_MAP: Record<string, MapRole> = {
  Top: "top",
  Jungle: "jungle",
  Mid: "mid",
  Bot: "bot",
  Support: "support",
};

/** A game of the planner draft whose picks can fill the map icons. */
export type DraftGameOption = { key: string; label: string; actions: DraftAction[] };

export function draftGameOptions(draft: PlannerDraft | null): DraftGameOption[] {
  if (!draft) return [];
  const options: DraftGameOption[] = draft.main.completed_games.map((game) => ({
    key: `done-${game.game_number}`,
    label: `Game ${game.game_number} (played)`,
    actions: game.actions,
  }));
  const current = draft.main.draft;
  if (current.actions.some((action) => action.kind === "pick")) {
    options.push({ key: `current-${current.game_number}`, label: `Game ${current.game_number} (in draft)`, actions: current.actions });
  }
  return options;
}

/**
 * Puts each drafted champion on the matching placed icon (same team and role).
 * Returns the new elements and how many icons got a champion.
 */
export function fillFromDraft(
  elements: MapElement[],
  actions: DraftAction[],
  catalog: ChampionCatalogItem[],
): { elements: MapElement[]; filled: number; missingIcons: number } {
  const names = new Map(catalog.map((champion) => [champion.id, champion.name]));
  let filled = 0;
  let missingIcons = 0;
  let next = elements;
  for (const action of actions) {
    if (action.kind !== "pick" || !action.role || !action.champion_id) continue;
    const role = DRAFT_ROLE_TO_MAP[action.role];
    const art = getChampionArt(names.get(action.champion_id) ?? action.champion_id);
    if (!role || !art) continue;
    const icon = next.find((element) => element.kind === "champion" && element.team === action.team_id && element.role === role);
    if (!icon) {
      missingIcons += 1;
      continue;
    }
    next = next.map((element) => (element.id === icon.id ? { ...element, champion: art.ddragonId } : element));
    filled += 1;
  }
  return { elements: next, filled, missingIcons };
}

/** Where each lane's box goes for Team B; Team A mirrors it (swap x and y). */
const OVERLAY_SPOTS_B: Record<MapRole, { x: number; y: number }> = {
  top: { x: 30, y: 8 },
  jungle: { x: 66, y: 24 },
  mid: { x: 56, y: 40 },
  bot: { x: 86, y: 50 },
  support: { x: 70, y: 90 },
};

function percent(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : `${Math.round(value * 100)}%`;
}

function signed(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : `${value > 0 ? "+" : ""}${Math.round(value)}`;
}

/** One read-only box per opponent player: name, most played champions and lane stats. */
export function buildOverlay(pools: TeamPools, team: TeamId): MapOverlayLabel[] {
  const labels: MapOverlayLabel[] = [];
  for (const player of pools.players) {
    const role = player.role ? DRAFT_ROLE_TO_MAP[player.role] : undefined;
    if (!role) continue;
    const spot = OVERLAY_SPOTS_B[role];
    const top = [...player.champions]
      .sort((a, b) => b.games - a.games)
      .slice(0, 3)
      .map((champion) => champion.name);
    const stats = [
      signed(player.gold_diff_at_15) ? `GD@15 ${signed(player.gold_diff_at_15)}` : null,
      percent(player.first_blood_rate) ? `FB ${percent(player.first_blood_rate)}` : null,
      percent(player.kill_participation) ? `KP ${percent(player.kill_participation)}` : null,
    ].filter(Boolean);
    labels.push({
      id: `overlay-${team}-${role}`,
      team,
      position: team === "team_b" ? spot : { x: spot.y, y: spot.x },
      title: `${player.name} · ${player.games} games`,
      lines: [top.join(", ") || "No champion data", stats.join(" · ") || "No lane stats"],
    });
  }
  return labels;
}
