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

### 2026-12-21 · Benjamin Asjali · Player card fixes (issue pending)
- Tool: Claude Code
- Asked: Put the lane icon at the top right of the player card, make champion names bold, and add a way to choose each team's IGL.
- Produced: A gold-framed lane box at the top right of each card, bold and shadowed champion names, and an IGL toggle at the bottom left of each card.
- Changed: `ChampionArt.tsx` (`PlayerCard`, `ChampionLoadingArt`) and `PlannerBoard.tsx` (IGL state for each team, cleared when a new series loads).
- Result: Checked in the browser. Setting an IGL switches that card to the gold IGL frame, and each team can have only one IGL. Lint passes.
- Time saved: Not measured
- PR: Not opened yet

### 2026-12-21 · Benjamin Asjali · Shared header logo (issue pending)
- Tool: Claude Code
- Asked: Use the MacroMind header image at the top of every page.
- Produced: The logo at `apps/web/public/assets/brand/macromind-header.png`, and `src/components/NavBar.tsx` (until now an empty placeholder), with the logo and links to Home, Series Setup, Series Planner and Scout Report.
- Changed: The Home, Series Setup, Series Planner and Scout Report pages now use `NavBar` in place of their own headers. Series Setup still links to the planner with the current series ID.
- Result: Checked all four pages in the browser, with no console errors. Lint and typecheck pass, apart from the known errors from the empty placeholder pages.
- Time saved: Not measured
- PR: Not opened yet
