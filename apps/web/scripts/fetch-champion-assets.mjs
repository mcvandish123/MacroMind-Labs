#!/usr/bin/env node
// Downloads League of Legends champion art from Riot's Data Dragon CDN
// (https://developer.riotgames.com/docs/lol#data-dragon) into public/assets/champions,
// plus the Summoner's Rift minimap used by Series Setup into public/assets/setup.
//
// - Data Dragon is Riot's public static-data CDN: it needs no API key, so no secret
//   is ever read, stored or shipped to the browser.
// - Only HTTPS is used, requests run a few at a time, and files that already exist
//   are skipped, so re-running the script does not re-download the whole roster.
// - The champion list comes from Data Dragon itself, never from the GRID hackathon
//   data, so nothing derived from the licensed data is written into the repo.
//
// Usage (from apps/web):
//   node scripts/fetch-champion-assets.mjs            # latest patch
//   node scripts/fetch-champion-assets.mjs --version 16.24.1
//   node scripts/fetch-champion-assets.mjs --force    # re-download every file

import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DDRAGON = "https://ddragon.leagueoflegends.com";
const LOCALE = "en_US";
const CONCURRENCY = 6;
const TILE_ID_SPELLING = { Fiddlesticks: "FiddleSticks" };

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const squareDir = path.join(webRoot, "public/assets/champions/square");
const loadingDir = path.join(webRoot, "public/assets/champions/loading");
const tileDir = path.join(webRoot, "public/assets/champions/tiles");
const setupDir = path.join(webRoot, "public/assets/setup");
const manifestPath = path.join(webRoot, "src/features/champion-assets/champion-manifest.json");

const args = process.argv.slice(2);
const force = args.includes("--force");
const versionArg = args.includes("--version") ? args[args.indexOf("--version") + 1] : null;

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
  return response.json();
}

async function exists(file) {
  try {
    return (await stat(file)).size > 0;
  } catch {
    return false;
  }
}

async function download(url, file) {
  if (!force && (await exists(file))) return "skipped";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await fetch(url);
    if (response.ok) {
      await writeFile(file, Buffer.from(await response.arrayBuffer()));
      return "downloaded";
    }
    // Back off on rate limiting or server errors; give up on anything else.
    if (response.status !== 429 && response.status < 500) throw new Error(`${response.status} for ${url}`);
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
  }
  throw new Error(`Gave up on ${url}`);
}

async function runPool(items, worker) {
  const queue = [...items];
  const results = [];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length) results.push(await worker(queue.shift()));
    }),
  );
  return results;
}

const version = versionArg ?? (await getJson(`${DDRAGON}/api/versions.json`))[0];
const { data } = await getJson(`${DDRAGON}/cdn/${version}/data/${LOCALE}/champion.json`);
const champions = Object.values(data)
  .map(({ id, key, name }) => ({ id, key, name }))
  .sort((a, b) => a.name.localeCompare(b.name));

await mkdir(squareDir, { recursive: true });
await mkdir(loadingDir, { recursive: true });
await mkdir(tileDir, { recursive: true });
await mkdir(setupDir, { recursive: true });

const failures = [];
const outcomes = await runPool(champions, async ({ id }) => {
  try {
    // Champion square: versioned. Loading screen: unversioned, skin 0 is the base skin.
    const square = await download(`${DDRAGON}/cdn/${version}/img/champion/${id}.png`, path.join(squareDir, `${id}.png`));
    const loading = await download(`${DDRAGON}/cdn/img/champion/loading/${id}_0.jpg`, path.join(loadingDir, `${id}_0.jpg`));
    // Tile: the base skin's face, centred and facing the camera. Series Setup map icons use it.
    // A few tile files keep an older spelling of the id on the CDN.
    const tileId = TILE_ID_SPELLING[id] ?? id;
    const tile = await download(`${DDRAGON}/cdn/img/champion/tiles/${tileId}_0.jpg`, path.join(tileDir, `${id}_0.jpg`));
    return [square, loading, tile];
  } catch (error) {
    failures.push(`${id}: ${error.message}`);
    return [];
  }
});

await writeFile(
  manifestPath,
  `${JSON.stringify({ source: "Riot Games Data Dragon", version, locale: LOCALE, champions }, null, 2)}\n`,
);

// Summoner's Rift (map 11) minimap, a flat 512×512 top-down view for the Series Setup map editor.
try {
  outcomes.push([
    await download(`${DDRAGON}/cdn/${version}/img/map/map11.png`, path.join(setupDir, "summoners-rift-minimap.png")),
  ]);
} catch (error) {
  failures.push(`map11: ${error.message}`);
}

const flat = outcomes.flat();
console.log(
  `Data Dragon ${version}: ${champions.length} champions, ` +
    `${flat.filter((o) => o === "downloaded").length} files downloaded, ` +
    `${flat.filter((o) => o === "skipped").length} already present.`,
);
if (failures.length) {
  console.error(`Failed:\n  ${failures.join("\n  ")}`);
  process.exitCode = 1;
}
