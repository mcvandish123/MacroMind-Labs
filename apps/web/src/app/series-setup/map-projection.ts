// Maps the plan's 0–100 map coordinates onto the Summoner's Rift minimap.
// Plans, the backend simulation and saved scenarios all use the 0–100 square
// (origin top-left, Team A base bottom-left); only drawing goes through this file.
//
// The minimap is Riot's Data Dragon map11.png (scripts/fetch-champion-assets.mjs):
// a flat top-down square whose edges are the map's edges, so the mapping is a plain
// scale. Baron (32,30) and Dragon (68,70) land on their pits in the art.
import type { MapPoint } from "@/services/api";

/** Drawing units per map unit. The 512px image is drawn across this whole space. */
export const MAP_SCALE = 12;

export const MAP_IMAGE = {
  src: "/assets/setup/summoners-rift-minimap.png",
  width: 100 * MAP_SCALE,
  height: 100 * MAP_SCALE,
} as const;

/** Map point (0–100) → drawing coordinates. */
export function toImage({ x, y }: MapPoint): MapPoint {
  return { x: x * MAP_SCALE, y: y * MAP_SCALE };
}

/** Drawing coordinates → map point; may fall outside 0–100 at the edges. */
export function toMap({ x, y }: MapPoint): MapPoint {
  return { x: x / MAP_SCALE, y: y / MAP_SCALE };
}

/** The playable area's outline in drawing coordinates, for an SVG polygon. */
export const PLAYABLE_OUTLINE = `0,0 ${MAP_IMAGE.width},0 ${MAP_IMAGE.width},${MAP_IMAGE.height} 0,${MAP_IMAGE.height}`;

/** A circle on the map, as polygon points in drawing coordinates. */
export function projectedCircle(center: MapPoint, radius: number, steps = 32): string {
  return Array.from({ length: steps }, (_, index) => {
    const angle = (index / steps) * Math.PI * 2;
    const p = toImage({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(" ");
}
