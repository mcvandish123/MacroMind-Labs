# Champion assets

## Log

### 2026-12-21 · Benjamin Asjali · Champion assets (issue pending)
- Tool: Claude Code
- Asked: Fetch champion square and loading screen art from Riot's Data Dragon, following Riot's developer policy and the hackathon data rules. Show the art in the Remaining Pools and the Game Draft Board, using the MacroMind frames and a test player photo.
- Produced: `apps/web/scripts/fetch-champion-assets.mjs`, `apps/web/public/assets/` (173 champion squares and loading screens from Data Dragon 16.24.1, plus MacroMind frames, lane icons and a test portrait), and `src/features/champion-assets/` (manifest, name lookup, `ChampionSquare`, `ChampionLoadingArt`, `PlayerCard`).
- Changed: The pools panel shows framed champion tiles for each role, with a "+N more" toggle and the search box at the top. The draft board now has player cards, framed bans, a Fearless row and a VS layout. The picker shows champion squares. The Riot legal notice is on the planner page.
- Result: All 155 LoL champions in the GRID catalog have art (checked locally; the champion list comes from Data Dragon, not GRID). `npm run lint` and the planner tests pass. `npm run build` was not run, because the empty placeholder pages are a known issue.
- Time saved: Not measured
- PR: Not opened yet
