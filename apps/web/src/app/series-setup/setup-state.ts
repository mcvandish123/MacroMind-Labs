import type {
  MapElement,
  MapPoint,
  MapRole,
  MapScenario,
  ScenarioStyle,
  SeriesSetup,
  TeamId,
} from "@/services/api";

export const MAP_ROLES: MapRole[] = ["top", "jungle", "mid", "bot", "support"];
export const MAX_WARDS_PER_TEAM = 10;
export const MAX_WAYPOINTS = 50;

export const ROLE_SHORT: Record<MapRole, string> = {
  top: "TOP",
  jungle: "JG",
  mid: "MID",
  bot: "BOT",
  support: "SUP",
};

export const STYLE_OPTIONS: { value: ScenarioStyle; label: string }[] = [
  { value: "balanced", label: "Balanced" },
  { value: "early_aggression", label: "Early aggression" },
  { value: "scaling", label: "Scaling" },
  { value: "objective_control", label: "Objective control" },
  { value: "teamfight", label: "Teamfight" },
  { value: "split_push", label: "Split push" },
  { value: "vision_control", label: "Vision control" },
];

export function styleLabel(style: ScenarioStyle): string {
  return STYLE_OPTIONS.find((option) => option.value === style)?.label ?? style;
}

export const TEAM_COLORS: Record<TeamId, { fill: string; stroke: string; text: string }> = {
  team_a: { fill: "#2563eb", stroke: "#93c5fd", text: "text-sky-300" },
  team_b: { fill: "#dc2626", stroke: "#fca5a5", text: "text-rose-300" },
};

export function teamName(series: SeriesSetup, team: TeamId): string {
  return team === "team_a" ? series.blue_team : series.red_team;
}

/** Placement tools for the map editor. */
export type EditorTool =
  | { kind: "move" }
  | { kind: "path" }
  | { kind: "place-champion"; team: TeamId; role: MapRole }
  | { kind: "place-ward"; team: TeamId };

export function clampPoint(point: MapPoint): MapPoint {
  const clamp = (value: number) => Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
  return { x: clamp(point.x), y: clamp(point.y) };
}

export function championId(team: TeamId, role: MapRole): string {
  return `${team === "team_a" ? "a" : "b"}-${role}`;
}

export function findChampion(elements: MapElement[], team: TeamId, role: MapRole): MapElement | undefined {
  return elements.find((element) => element.kind === "champion" && element.team === team && element.role === role);
}

export function nextWardId(elements: MapElement[], team: TeamId): string | null {
  const prefix = `${team === "team_a" ? "a" : "b"}-ward-`;
  const wards = elements.filter((element) => element.kind === "ward" && element.team === team);
  if (wards.length >= MAX_WARDS_PER_TEAM) return null;
  for (let n = 1; n <= MAX_WARDS_PER_TEAM * 2; n += 1) {
    const id = `${prefix}${n}`;
    if (!elements.some((element) => element.id === id)) return id;
  }
  return null;
}

/** Place a champion, or move it if that team already has one in this role. */
export function placeChampion(elements: MapElement[], team: TeamId, role: MapRole, point: MapPoint): MapElement[] {
  const id = championId(team, role);
  const existing = elements.find((element) => element.id === id);
  if (existing) {
    return elements.map((element) => (element.id === id ? { ...element, position: point } : element));
  }
  return [...elements, { id, kind: "champion", team, role, position: point, path: [] }];
}

export function placeWard(elements: MapElement[], team: TeamId, point: MapPoint): MapElement[] {
  const id = nextWardId(elements, team);
  if (!id) return elements;
  return [...elements, { id, kind: "ward", team, role: null, position: point, path: [] }];
}

export function moveElement(elements: MapElement[], id: string, point: MapPoint): MapElement[] {
  return elements.map((element) => (element.id === id ? { ...element, position: point } : element));
}

export function addWaypoint(elements: MapElement[], id: string, point: MapPoint): MapElement[] {
  return elements.map((element) =>
    element.id === id && element.kind === "champion" && element.path.length < MAX_WAYPOINTS
      ? { ...element, path: [...element.path, point] }
      : element,
  );
}

export function clearPath(elements: MapElement[], id: string): MapElement[] {
  return elements.map((element) => (element.id === id ? { ...element, path: [] } : element));
}

export function removeElement(elements: MapElement[], id: string): MapElement[] {
  return elements.filter((element) => element.id !== id);
}

export function elementLabel(element: MapElement): string {
  return element.kind === "ward" ? "W" : ROLE_SHORT[element.role ?? "mid"];
}

export function sameElements(a: MapElement[], b: MapElement[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isDirty(scenario: MapScenario, elements: MapElement[], name: string): boolean {
  return scenario.saved_at === null || scenario.name !== name || !sameElements(scenario.elements, elements);
}

export function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  // The API client throws "API <status>: <body>"; surface FastAPI's detail when present.
  const match = error.message.match(/^API (\d+): ([\s\S]*)$/);
  if (!match) return error.message;
  try {
    const body = JSON.parse(match[2]) as { detail?: unknown };
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail)) {
      return body.detail
        .map((item) => (typeof item === "object" && item && "msg" in item ? String(item.msg) : String(item)))
        .join("; ");
    }
  } catch {
    // Not JSON; fall through.
  }
  return `${fallback} (HTTP ${match[1]})`;
}
