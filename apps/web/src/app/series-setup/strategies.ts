// Ready-made execution strats for the Series Setup map: each one places a team's five
// champions, their movement arrows and their wards. Coaches then adjust them by hand.
//
// Every play is written once for Team A (blue, bottom-left base). Summoner's Rift is
// mirrored across the diagonal from the top-left corner to the bottom-right corner, so
// swapping x and y gives the same play for Team B (red, top-right base): top lane stays
// top lane, Baron stays Baron and Dragon stays Dragon.
//
// Positions are hand-placed approximations on the 0–100 minimap, not data from games.
import type { GameType, MapElement, MapPoint, MapRole, TeamId } from "@/services/api";

import { championId, MAP_ROLES } from "./setup-state";

type Spot = [number, number];

type StrategyPlan = {
  /** Start spot and movement arrow for each role. */
  champions: Record<MapRole, { start: Spot; path?: Spot[] }>;
  wards: Spot[];
};

export type ExecutionStrategy = {
  id: string;
  name: string;
  phase: GameType;
  summary: string;
  /** Talking points copied into the coach notes. */
  steps: string[];
  plan: StrategyPlan;
};

// Team A landmarks (Team B gets them mirrored).
const LANE_START: Record<MapRole, Spot> = {
  top: [9, 38],
  jungle: [24, 56],
  mid: [42, 58],
  bot: [62, 91],
  support: [66, 88],
};

export const STRATEGIES: ExecutionStrategy[] = [
  {
    id: "level-one-invade",
    name: "Level 1 invade",
    phase: "early_game",
    summary: "All five enter the enemy top-side jungle before minions spawn to steal a camp or catch the jungler.",
    steps: [
      "Group in our top-side river bush before 0:55.",
      "Walk in together through the enemy's top-side entrance and ward their buff.",
      "If their jungler shows on the far side, take the buff; if they collapse, fight only at five versus four or better.",
      "Back off by 1:25 so laners don't lose the first wave.",
    ],
    plan: {
      champions: {
        top: { start: [20, 50], path: [[30, 38], [42, 28], [52, 22]] },
        jungle: { start: [27, 55], path: [[36, 42], [48, 32], [58, 26]] },
        mid: { start: [34, 46], path: [[42, 36], [52, 28], [62, 22]] },
        bot: { start: [24, 62], path: [[34, 48], [46, 36], [56, 30]] },
        support: { start: [31, 40], path: [[38, 32], [48, 22], [60, 16]] },
      },
      wards: [[52, 24], [64, 30], [44, 34]],
    },
  },
  {
    id: "dragon-setup",
    name: "Dragon setup",
    phase: "early_game",
    summary: "Bot side and mid take river control and vision a minute before Dragon spawns, then start it with priority.",
    steps: [
      "Mid and bot lane push their waves first so they arrive with priority.",
      "Support sweeps the river and wards the enemy's raptor entrance and the pixel brush.",
      "Jungler starts Dragon only when the enemy jungler is shown elsewhere or our lanes are ahead.",
      "Top holds the wave and teleports only if the enemy contests with five.",
    ],
    plan: {
      champions: {
        top: { start: [9, 30], path: [[9, 22]] },
        jungle: { start: [52, 74], path: [[60, 72], [66, 70]] },
        mid: { start: [46, 54], path: [[56, 62], [64, 66]] },
        bot: { start: [64, 91], path: [[66, 82], [67, 76]] },
        support: { start: [74, 86], path: [[78, 78], [75, 70], [71, 66]] },
      },
      wards: [[70, 62], [78, 66], [62, 58], [74, 74]],
    },
  },
  {
    id: "baron-siege",
    name: "Baron setup",
    phase: "late_game",
    summary: "Clear vision around Baron, push side waves, then group at the pit with control of the enemy's entrances.",
    steps: [
      "Push bot and mid waves first so the enemy has to answer them.",
      "Support and jungler clear wards in the enemy's top-side jungle and place their own deep.",
      "Start Baron only with vision on at least four enemies or a numbers advantage.",
      "If they contest, fight at the pit entrance, not inside it.",
    ],
    plan: {
      champions: {
        top: { start: [9, 34], path: [[14, 26], [22, 26], [28, 28]] },
        jungle: { start: [30, 44], path: [[30, 36], [31, 31]] },
        mid: { start: [40, 48], path: [[38, 38], [35, 33]] },
        bot: { start: [34, 52], path: [[30, 42], [27, 34]] },
        support: { start: [38, 40], path: [[42, 30], [40, 24], [36, 26]] },
      },
      wards: [[40, 22], [46, 30], [24, 20], [36, 40], [50, 24]],
    },
  },
  {
    id: "top-side-gank",
    name: "Top-side jungle gank",
    phase: "early_game",
    summary: "Jungler clears toward top and ganks top lane at level 3 while mid watches the river.",
    steps: [
      "Jungler starts bot side and clears three camps toward top.",
      "Top keeps the wave near our tower so the enemy top laner is far from safety.",
      "Mid wards the top-side river brush and shoves to be first to move.",
      "Bot side plays safe; they get no help before 3:30.",
    ],
    plan: {
      champions: {
        top: { start: [9, 42], path: [[9, 32]] },
        jungle: { start: [52, 74], path: [[44, 64], [30, 56], [22, 46], [14, 36], [10, 30]] },
        mid: { start: [44, 56], path: [[36, 48], [30, 42]] },
        bot: { start: [62, 91] },
        support: { start: [70, 88] },
      },
      wards: [[20, 36], [30, 40]],
    },
  },
  {
    id: "split-push-131",
    name: "1-3-1 split push",
    phase: "mid_game",
    summary: "Top and bot pressure the side lanes while three hold mid, forcing the enemy to split up.",
    steps: [
      "Top and bot push their side waves past the enemy's first tower.",
      "Mid, jungler and support hold the mid lane and don't start fights without the side laners.",
      "If the enemy sends three or more to one side, the others take a tower or an objective.",
      "Ward the jungle entrances near both side lanes so the split pushers can't be collapsed on.",
    ],
    plan: {
      champions: {
        top: { start: [9, 30], path: [[10, 16], [20, 9], [32, 9]] },
        jungle: { start: [38, 54], path: [[46, 48]] },
        mid: { start: [46, 54], path: [[52, 48], [56, 44]] },
        bot: { start: [70, 91], path: [[84, 90], [91, 80], [91, 68]] },
        support: { start: [44, 62], path: [[50, 56]] },
      },
      wards: [[26, 18], [82, 74], [60, 40], [40, 60]],
    },
  },
  {
    id: "vision-control",
    name: "Deep vision sweep",
    phase: "mid_game",
    summary: "Support and jungler sweep and ward the enemy jungle while lanes hold, setting up the next objective.",
    steps: [
      "Lanes push first so the sweep is safe.",
      "Support and jungler enter together with sweepers and clear the enemy's river wards.",
      "Place control wards in both river bushes and deep wards on the enemy's buffs.",
      "Leave as soon as two or more enemies are missing.",
    ],
    plan: {
      champions: {
        top: { start: [9, 28] },
        jungle: { start: [50, 58], path: [[58, 50], [64, 44], [72, 38], [76, 30]] },
        mid: { start: [40, 52], path: [[46, 48]] },
        bot: { start: [66, 91] },
        support: { start: [56, 66], path: [[62, 56], [68, 48], [76, 42], [80, 34]] },
      },
      wards: [[66, 46], [74, 36], [78, 26], [56, 52], [44, 44]],
    },
  },
];

export function strategyById(id: string): ExecutionStrategy | undefined {
  return STRATEGIES.find((strategy) => strategy.id === id);
}

function forTeam([x, y]: Spot, team: TeamId): MapPoint {
  return team === "team_a" ? { x, y } : { x: y, y: x };
}

/**
 * Replace one team's champions and wards with the strat's. The other team, fight
 * markers and drawings stay as they are.
 */
export function applyStrategy(elements: MapElement[], strategy: ExecutionStrategy, team: TeamId): MapElement[] {
  const kept = elements.filter((element) => !(element.team === team && (element.kind === "champion" || element.kind === "ward")));
  const prefix = team === "team_a" ? "a" : "b";
  const champions: MapElement[] = MAP_ROLES.map((role) => {
    const { start, path = [] } = strategy.plan.champions[role] ?? { start: LANE_START[role] };
    const id = championId(team, role);
    // Keep the champion already chosen for this icon.
    const champion = elements.find((element) => element.id === id)?.champion;
    return {
      id,
      kind: "champion",
      team,
      role,
      ...(champion ? { champion } : {}),
      position: forTeam(start, team),
      path: path.map((spot) => forTeam(spot, team)),
    };
  });
  const wards: MapElement[] = strategy.plan.wards.map((spot, index) => ({
    id: `${prefix}-ward-${index + 1}`,
    kind: "ward",
    team,
    role: null,
    position: forTeam(spot, team),
    path: [],
  }));
  return [...kept, ...champions, ...wards];
}

/** The strat as plain text for the coach notes. */
export function strategyNotes(strategy: ExecutionStrategy, teamName: string): string {
  return [`${strategy.name} (${teamName})`, strategy.summary, ...strategy.steps.map((step) => `- ${step}`)].join("\n");
}
