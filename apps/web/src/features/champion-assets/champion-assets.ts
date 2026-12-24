// Resolves champion art stored in public/assets/champions.
// The art and champion-manifest.json come from Riot's Data Dragon CDN through
// scripts/fetch-champion-assets.mjs; run it again after a new patch.
import manifest from "./champion-manifest.json";

export type ChampionArt = {
  /** Data Dragon champion id, e.g. "MonkeyKing" for Wukong. */
  ddragonId: string;
  displayName: string;
  /** 120×120 champion square. */
  square: string;
  /** 308×560 base-skin loading screen art. */
  loading: string;
  /** 380×380 base-skin face, centred and facing the camera (Series Setup map icons). */
  tile: string;
};

export const ASSET_ROOT = "/assets";
export const DATA_DRAGON_VERSION = manifest.version;

export const FRAME_ASSETS = {
  playerCard: `${ASSET_ROOT}/frames/player-card-available.png`,
  playerCardIgl: `${ASSET_ROOT}/frames/player-card-igl.png`,
  /** Card frames without the "PICKED" badge, for slots still waiting on a pick. */
  playerCardBlank: `${ASSET_ROOT}/frames/player-card-blank.png`,
  playerCardIglBlank: `${ASSET_ROOT}/frames/player-card-gold-blank.png`,
  poolBanned: `${ASSET_ROOT}/frames/pool-banned.png`,
  poolPicked: `${ASSET_ROOT}/frames/pool-picked.png`,
  poolLocked: `${ASSET_ROOT}/frames/pool-locked.png`,
} as const;

/** Placeholder until verified player photos are available. */
export const TEST_PLAYER_PORTRAIT = `${ASSET_ROOT}/players/test-player.png`;

export const LANE_ICONS: Record<string, string> = {
  Top: `${ASSET_ROOT}/lanes/top.png`,
  Jungle: `${ASSET_ROOT}/lanes/jungle.png`,
  Mid: `${ASSET_ROOT}/lanes/mid.png`,
  Bot: `${ASSET_ROOT}/lanes/bot.png`,
  Support: `${ASSET_ROOT}/lanes/support.png`,
};

/** "Kai'Sa", "kaisa" and "Kai Sa" all normalize to "kaisa". */
function normalize(name: string): string {
  return name.toLocaleLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
}

const artByName = new Map<string, ChampionArt>();
for (const { id, name } of manifest.champions) {
  const art: ChampionArt = {
    ddragonId: id,
    displayName: name,
    square: `${ASSET_ROOT}/champions/square/${id}.png`,
    loading: `${ASSET_ROOT}/champions/loading/${id}_0.jpg`,
    tile: `${ASSET_ROOT}/champions/tiles/${id}_0.jpg`,
  };
  // Match on the display name ("Wukong") and the Data Dragon id ("MonkeyKing").
  artByName.set(normalize(name), art);
  if (!artByName.has(normalize(id))) artByName.set(normalize(id), art);
}

/** Returns local champion art for a champion name, or null when none is stored. */
export function getChampionArt(name: string | null | undefined): ChampionArt | null {
  if (!name) return null;
  return artByName.get(normalize(name)) ?? null;
}
