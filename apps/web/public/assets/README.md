# Web assets

| Folder | What | Source |
|---|---|---|
| `champions/square/{Id}.png` | 120×120 champion squares | Riot Data Dragon |
| `champions/loading/{Id}_0.jpg` | Base-skin loading screen art | Riot Data Dragon |
| `setup/summoners-rift-minimap.png` | 512×512 Summoner's Rift minimap for the Series Setup map editor | Riot Data Dragon |
| `frames/` | Player card frames (normal, IGL) and pool tile frames (banned, picked, locked) | MacroMind design |
| `lanes/` | Role icons | MacroMind design |
| `players/test-player.png` | Placeholder player photo until real photos are available | MacroMind design |

Refresh the champion art and minimap after a patch, from `apps/web`:

```bash
node scripts/fetch-champion-assets.mjs
```

Data Dragon needs no API key. Never put a Riot API key in frontend code. Pages that show Riot art must show Riot's legal notice (the Series Planner footer and the Series Setup map do).
