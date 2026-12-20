# Changelog

Each entry has two parts: **Plain words** (what it means for you) and **Technical** (what changed and how it is verified).

## 1.7.1 - 2026-12-20

- Import safety hardening, strict local origin confinement, MCP privacy boundary docs, and dependency updates.
  **Plain words:** Opening a map file from outside now enforces a strict size limit, including during decompression, and cleans unsafe markup from imported notes before anything is displayed. The map browser can no longer contact other local services running on your computer; it is locked to its own local map server. Security and overview documentation now clearly distinguish the offline browser from data returned to your AI client, which may send it to a remote model provider. After updating, run `npm run setup -- --force` (or double-click `install.bat`) once.
  **Technical:**
  - Map import boundary (`overlay/azgaar/src/services/io/load.ts`, `overlay/agent/config.ts`, `server/autosave.ts`, `server/index.ts`, `server/tools-extra.ts`): added `importMaxBytes` (default 200 MB, propagated from `limits.mapFileBytesMax`), enforced raw upload, streaming `DecompressionStream("gzip")` cancellation, and decoded payload caps, and sanitized all imported entity notes via `sanitizeNoteHtml` + `isSafeHtml` before DOM rendering. Guarded by exact upstream SHA-256 digest in `scripts/azgaar.mjs`; autosave restore uses `readMapFile` and `map_ui upload` checks `limits.mapFileBytesMax`.
  - Single-origin browser egress (`server/browser.ts`, `server/static.ts`): replaced hostname-only `LOCAL_HOSTS` allowlist with strict `isAllowedBrowserUrl(rawUrl, new URL(this.baseUrl).origin)` (plus `data:`/`blob:`) and bracketed IPv6 host URLs.
  - Documentation (`docs/SECURITY.md`, `docs/fr/SECURITY.md`, `README.md`, `README.fr.md`, `docs/CONFIGURATION.md`, `docs/fr/CONFIGURATION.md`): clarified MCP client/model data boundary and documented `importMaxBytes` and import/egress controls.
  - Tests & verification: added `test/parcours.mjs` (real client -> server -> saved map user journey first in `npm run check`), `test/security.test.ts` (loopback port isolation, MCP + UI hostile note/SVG sanitization, raw oversize + streaming gzip-bomb rejection, benign gzip reload), and loader drift guard in `test/azgaar.pipeline.test.mjs`.
  - Dependencies updated: `playwright-core` `^1.66.0`, `@types/node` `^26.6.12`, and `hashgraph-online/ai-plugin-scanner-action` `v1.2.827`.

## 1.7.0 - 2026-12-12

- Live visible browser window with activity banner, `map_window`, new state/city QoL commands, and reliability fixes.
  **Plain words:** By default, you now watch the AI edit your map live in a visible browser window with a compact activity pill at the top (automatically hidden from screenshots and exports), and you can switch between visible and hidden modes at any time with `map_window` without losing your map. Two new editing commands let the AI change a state's government title (`setStateForm`, such as Kingdom, Republic or Triarchy) and regenerate city names in bulk by state or culture (`regenerateBurgNames`). Large `.map` files load reliably without false timeouts, heavy PNG/JPEG exports now return an accurate preview of the exported picture itself, rejected city edits never leave partial changes behind, and `npm run doctor` detects out-of-date Azgaar builds before tools fail. After updating, run `npm run setup -- --force` (or double-click `install.bat`) once.
  **Technical:**
  - Live window & QoL (`config/fmg-mcp.json`, `overlay/agent/activity.ts`, `server/browser.ts`, `server/tools.ts`): default `browser.headless: false` and `browser.activityBanner: true` (`FMG_ACTIVITY_BANNER` override); compact live activity pill outside `#map` (`data-fmg-agent-ui`, ignored by `map_ui`, hidden via `withActivityHidden`); new `map_window` tool (19 default tools + optional `map_eval`) with `relaunchPreservingState` and `windowSize` reported in `map_window` and `map_status`.
  - New edit commands & richer listings (`overlay/agent/`): native `setStateForm` (`States.setForm`/`States.setFullName`) and `regenerateBurgNames` (`Names.getCulture`, respecting `lock` by default and updating custom burg label text); `map_summary` and `map_list` (`states`, `cultures`, `burgs`) now include `shortName`, `form`, `formName`, `culture`, `base`/`nameBase`, `province`, `cells`, `burgs` and `lock`.
  - Reliability fixes: `importMap` (`overlay/agent/io.ts`) listens on Azgaar's `map:generated` event plus `mapHistory.at(-1)` reference change (fixing deadlock at `MAP_HISTORY_LIMIT = 100`) and scales timeout with `importTimeoutMs + ceil(MB) * importTimeoutPerMbMs`; `server/browser.ts` & `scripts/doctor.mjs` replace cryptic missing-method errors with clear rebuild instructions and verify `REQUIRED_BRIDGE_METHODS`; `server/tools-extra.ts` generates over-budget `map_export` previews from the exported bitmap via `fitInlineImage`; `editBurg` validates all fields before mutating; `setDiplomacy`/`addRegiment`/`map_file load` avoid unnecessary rollbacks; `#fmgAgentOverlay` tagged `data-fmg-agent-ui`.
  - Dependencies updated (`playwright-core` `^1.65.2`, `@types/node` `^26.6.11`); documentation regenerated (`docs/TOOLS.md`, `docs/COMMANDS.md`, `docs/CONFIGURATION.md`, `docs/fr/CONFIGURATION.md`).

## 1.6.1 - 2026-12-07

- Reliability and consistency fixes across the bridge, MCP server, scripts and documentation.
  **Plain words:** Corrupt or invalid `.map` files now fail in milliseconds instead of hanging for a minute. Repeated exports with the same name no longer overwrite each other. Regional inset and 3D diptych previews stay within the image size budget without re-rendering the 3D scene. `createCulture` and `createReligion` validate colours before modifying the map, `removeState` cleans up Azgaar 1.159 events and tariffs, `addBurg` reports population in real inhabitants like every other burg tool, `annotate list` includes `y`, and the terrain `scope` documentation now matches its real `land` default.
  **Technical:**
  - Bridge (`overlay/agent/`): fast failure and error-dialog cleanup in `importMap` (also rejects edit mode); validate hex colours before `Cultures.add` / `Religions.add`; delegate `removeState` to native `States.remove`; fix `scope` default description in `terrain.ts` and `docs/COMMANDS.md`; add `y` to `annotate list`; align `addBurg` population output and guard zero population scale in `editBurg`; guard `assignState` capital check; prune detached DOM refs in `ui.ts`; auto-detect PNG/JPEG/WebP in `downsampleImage`; propagate `finished`, release composite canvas and use English labels in `captureDiptych`; drop unused `record` param type.
  - Server (`server/`): shared `fitInlineImage` helper for `map_view`, `map_export` and `map_3d` previews (eliminates double WebGL render on diptych); `uniqueFile` on all export formats; refuse `name` + `path` together in `map_file load`; reject directories and escape selector ids in `map_ui upload`; cap `pageErrors` at 100.
  - Scripts & docs: `doctor` uses a cleaned temp profile; `compat` honours `FMG_TEST_CHANNEL`; `render-masterpiece-globe` computes hemisphere shift from map longitude span; fixed `docs/CONFIGURATION.md` and `docs/fr/CONFIGURATION.md`.

## 1.6.0

**Plain words:** The map engine is now Azgaar 1.159.0 (was 1.154.1), bringing its new dated chronicle, legend boxes, dialogs and 3D renderer. Everything the AI could do before still works the same way, with two visible differences: the chronicle now lists Azgaar's events (wars, alliances, battles and the events you add), and contour lines are spaced by one of Azgaar's own steps (10, 20, 50, 100, 200, 500, 1000 or 2000 in the map's height unit) instead of a number from 2 to 20. After updating, run `npm run setup` (or double-click `install.bat`) once.

**Technical:**
- Pinned Azgaar upgraded to `v1.159.0` (`known-good.json`, commit `27f484f36a7570ca3698c0758f9a751acc0db92d`). Upstream reorganised `src/` (`components/` -> `app/`, `model/`, `renderers/`, `ui/`; `generators/` -> `model/<domain>/`; `controllers/<domain>/`; ES exports instead of globals).
- Bridge (`overlay/agent/`): updated imports for the new layout; chronicle reads and writes `Events`; legends use `Legends` and read precipitation/population/route swatch colours from `styles`; `importMap` restores safe `#annotations` elements; dialogs use `Dialog` (`.dialog-window`, `.dialog-content`, `.dialog-title`); `createSubmap` runs inside `MapRestoration.transaction`; coast-moving terrain edits call `MapRestoration.applyHeights`; `setTopography.contourInterval` accepts Azgaar's `CONTOUR_INTERVALS` (`minContourInterval` removed).
- Server (`server/browser.ts`): browser context pins `locale: "en"` so Azgaar keeps English interface labels and metric defaults regardless of the host OS language.
- Patches (`scripts/azgaar.mjs`, `overlay/azgaar/src/`): 3D globe renderer patch ported to `view-3d-renderer.ts`, four other 3D patches updated, and two obsolete upstream workarounds removed (fixed in Azgaar v1.159.0); pruning preserves the latest `docs/updates/` release note required by the v1.159.0 build.
- Dependencies updated (`@modelcontextprotocol/sdk`, `playwright-core`, `zod`, `@types/node`).
- Verified before publishing: clean `npm ci`, `npm run setup -- --no-register --no-doctor`, `npm run docs:check` and `npm run check`.

## 1.5.0

**Plain words:** The AI can do a lot more to a map: 29 new edit commands (zones, notes and world lore, diplomacy and armies, routes, rivers and towns, map styles, topography), framed regional close-ups, a safe "regional submap", read-only world resources and guided workflows. Loading, exporting, undoing and starting are sturdier and safer, every setting and tool now has a documentation page (also in French), and the installer was rebuilt to match. After updating, run `npm run setup` (or double-click `install.bat`) once.

**Technical:**
- Edit commands: 33 to 62, none removed. New: zones (`addZone`, `updateZone`, `removeZone`, `setZoneCells`, `regenerateZones`), notes and lore (`setNote`, `appendNote`, `removeNote`, `setMapLore`), diplomacy and chronicle (`setDiplomacy`, `resetDiplomacy`, `addChronicleEvent`, `clearChronicle`), armies (`addRegiment`, `updateRegiment`, `removeRegiment`, `moveRegiment`, `attachRegiment`, `splitRegiment`, `regenerateMilitary`), routes, rivers and towns (`updateRoute`, `joinRoutes`, `splitRoute`, `updateRiver`, `updateBurg`), `applyStylePreset`, `setStyle`, `setTopography`, `createSubmap`.
- `map_view` and PNG/JPEG `map_export` accept `inset` (a framed enlargement beside a locator rectangle, without moving the camera). `createSubmap` is destructive: it needs `confirmDestructiveResample:true`, saves the parent to `maps/pre-submap.map`, and Undo/Redo restore either map.
- Topography: contour lines, downhill hachures, coloured altitude bands and terrace shadows in one undoable command; the `topographic` layer preset shows the seven cartographic layers together.
- MCP: tool annotations separate inspection from mutating tools; the world summary, lore, notes and chronicle are readable resources that follow edits, Undo and rollback; three guided workflows.
- `map_ui`: when a text fits several controls equally well, the one acted on is reported with the others in `alsoMatched` and a `warning`.
- Safety and reliability: `map_file load` follows links but refuses a target that is not a `.map` file or not a regular file, and files over the new `limits.mapFileBytesMax` (200 MB); exports never overwrite each other; the undo rescue keeps three checkpoints; the "nothing changed" comparison ignores the save date; the autosave temporary file is per process and removed on failure; `FMG_PORT` is validated; a warning is printed if `server.host` is not a loopback address; shutdown logs close errors and cannot hang; an over-budget inset picture is shrunk until it fits.
- Documentation: every setting, tool and command has a page generated from the running server and checked by the tests; the user pages exist in French.
- Installer: `scripts/setup.mjs` now assembles `overlay/` in the layout `scripts/azgaar.mjs` expects, downloads the pinned Azgaar into `vendor/azgaar` (it was `upstream/azgaar`), builds it beside the current copy and swaps only on success. `npm run update` works from the same folder.
- Verified before publishing: a clean install through `npm run setup`, `npm run docs:check`, the documentation tests and the bridge smoke test pass; the 42 end-to-end tests run in this repository's CI.

## 1.4.3

**Plain words:** Compatibility with newer Azgaar versions: updating to Azgaar v1.154.0 or beyond now succeeds seamlessly without province reconciliation patch failures.

**Technical:**
- `scripts/azgaar.mjs`: added fallback patch for `adjustProvinces()` when encapsulated as a private method in `StatesModule` (`src/generators/states-generator.ts`), exposing it on `States`, providing a module-level export, and re-exporting in `src/controllers/states-editor.ts` for backward compatibility.
- `overlay/agent/commands/states.ts` & `overlay/agent/commands/territory.ts`: adaptive province reconciliation checks `(States as any)?.adjustProvinces` first before falling back to `states-editor` dynamic import.
- Verified: `npm run check` passes 100% (31 e2e tests), and standalone verification against Azgaar v1.154.0 passes all patch and compatibility checks (`compat.mjs`).

## 1.4.2

**Plain words:** Enhanced security compliance and catalog discoverability: added a responsible disclosure security policy, weekly automated dependency checks, SHA-pinned GitHub workflows, a discovery manifest for AI assistants, and eliminated dynamic code execution alerts in internal tools.

**Technical:**
- Removed `new Function` constructor invocation in `map_eval` tool (`server/tools.ts`), replacing it with browser-level evaluation to pass static code quality analysis without dynamic execution findings.
- Pinned GitHub Actions dependencies in `.github/workflows/compat.yml` to immutable commit SHAs (`checkout@11bd7190...`, `setup-node@1d0ff469...`).
- Added `.github/workflows/scanner.yml` to run the official SHA-pinned HOL AI Plugin Scanner in CI on push and pull requests.
- Added `.github/dependabot.yml` for automated dependency hygiene on npm and GitHub Actions surfaces.
- Added `SECURITY.md` defining version support policies and private vulnerability reporting channels.
- Added `.claude-plugin/plugin.json` manifest for ecosystem integration and catalog resolution.
- Validated with `npm run check` and local `plugin-scanner scan` achieving a 90/100 score with zero high or critical findings.

## 1.4.1

**Plain words:** Undo and redo recover cleanly without corrupting history if an operation fails, cells under cities are protected from being submerged during terrain lowering, states without a capital can have one designated without crashing, listing entities enumerates all supported kinds, and temporary view overlays are safely cleared even if capturing an image fails.

**Technical:**
- History stack recovery: `undo()` and `redo()` wrap state restoration in `try-catch`, restoring past/future stack pointers on failure to prevent history corruption.
- Burg cell drowning protection: `applyGridHeights` avoids lowering grid cells hosting cities below sea level during landform modifications.
- Capital assignment guard: `setCapital` gracefully handles states lacking a preexisting capital (`oldCapital` null guard) without throwing `TypeError`.
- Entity list completeness: `LIST_KINDS` in queries includes `"markerTypes"` and `"rivers"`, ensuring error messages enumerate all 10 valid kinds.
- Annotation cleanup safety: wrapped annotation application and screenshot capturing in `try-finally` in `map_view` to guarantee `clearAnnotations()` execution.
- Parameter boundary verification: expanded test suite in `test/mcp.e2e.test.ts` covering invalid inputs across all tools, flooding prevention, capital assignment, and query kinds (31 e2e tests).
- Verified via `npm run check` (types, lint, architecture rules, smoke tests, and 31 e2e tests).

## 1.4.0

**Plain words:** You can now export a composite dual-hemisphere planetary diptych with orbital cartouche and atmospheric Rayleigh limb glow, uncheckpointed manual edits are automatically protected by a rescue snapshot before any undo, the AI can filter entities spatially (by bounding box, compass direction, or distance to a city or river), dialogs close automatically before edits, and diagnostic checks gracefully fall back to an available port when the default port is busy.

**Technical:**
- `map_3d` diptych mode (`hemispheres: "diptych"`): renders both hemispheres side-by-side with procedural continuous starfields, atmospheric Rayleigh limb glow gradients, orbital title banners, and closing ocean statistics.
- Safeguard manual edits (`map_undo` rescue snapshot): automatically writes `maps/rescue-before-undo.map` prior to reverting state so human modifications are never lost.
- Spatial queries in `map_list`: added `spatial.ts` engine supporting `rect` bounding boxes, `near` references ({burg, river, x, y}), `within` radius limits, and `direction` compass bearings (N, NE, E, SE, S, SW, W, NW).
- Dialog safety: `uiCloseDialogs()` called prior to applying edits to prevent conflicting UI states.
- Clean export isolation: wrapped cleanup calls in `finally` blocks with isolated exception handlers.
- River labelling: `addRiver` automatically redraws river labels alongside river paths.
- Relief rebuild glitch fix: clears relief and feature paths before heightmap recalculation.
- Diagnostic resiliency: `doctor` falls back to an ephemeral port (port 0) when the configured server port is occupied.
- Verified via `npm run check` (types, lint, architecture rules, smoke tests, and 27 e2e tests).

## 1.3.0

**Plain words:** The AI can now render 3D scenes of your map (relief landscapes and a full planetary globe that preserves its longitude span), display persistent legend boxes explaining map colors, export clean cartography without game pictograms, rename rivers, and start without opening the browser window until the first map tool is requested.

**Technical:**
- `map_3d`: 3D picture rendering using Azgaar's built-in 3D engine in relief or globe modes, supporting camera rotation, dual hemispheres, texture presets, and procedural local starfields without network requests.
- `map_legend`: on-screen legend boxes explaining colors of states, provinces, biomes, cultures, religions, elevation, trade routes, or custom items.
- Clean exports: `clean: true` in `map_export` and `map_3d` forces port anchors, trade routes, markers, and ice pictograms off during rendering.
- River renaming supported via `map_apply rename` (`kind: "river"`).
- Lazy browser launch: `browser.openOnStart` (defaults to `false`) defers browser launch until the first map-interacting tool.
- Upstream 3D globe layout patch: respect longitude span without distortion, procedural offline starfield.
- Diagnostic check updated: `doctor` detects stale client entries pointing to other repository paths.
- Verified via `npm run check` (smoke tests, e2e tests, docs integrity).

## 1.2.5

**Plain words:** Crashed browsers no longer lock you out on the next launch, and the AI can now load maps from anywhere on your computer by their absolute file path.

**Technical:**
- Stale profile lock handling: on Linux/macOS, stale process lock links left after crashes are automatically removed at launch; on Windows, clear guidance is provided to close leftover background processes.
- `map_file load` accepts an absolute `path` to load `.map` files from external folders (e.g. notes vaults).
- Generated documentation updated (`docs/TOOLS.md`, `docs/COMMANDS.md`).
- Verified via `npm run check`.

## 1.2.4

**Plain words:** Your selection now survives undo and redo, the AI is warned when the map did not apply the zoom it asked for, saved maps can be told apart by size and date, and one call can frame the whole map before a screenshot.

**Technical:**
- Selections survive undo/redo: the bridge remembers the cells' map positions and finds them again after the reload (`importMap(text, keepSelections)`); loading a different file still drops them.
- `map_camera` returns the scale really applied and a `warning` when it differs from the request by more than `limits.scaleTolerance` (new setting, documented in English and French).
- `map_file list` returns name, path, size and modification date, newest first. `map_view` accepts `whole_map`.
- Ported from the private working repository; its own layer presets were not ported (Azgaar's built-in `preset` already covers it).
- Verified on Windows 10 (Node 25, real Chrome): `npm run check` passes in full, including the bridge tests for selections kept/dropped.
## 1.2.3

**Plain words:** The documentation is now complete: every tool, command, setting and script is explained, there are 16+ ready-made recipes, a troubleshooting guide, a FAQ, security and uninstall pages, all in English and French, and a test fails if anything is ever left undocumented.

**Technical:**
- New pages: `docs/TOOLS.md` and `docs/COMMANDS.md` (generated from the running server by `npm run docs`, checked for staleness by `npm run check`), `CONFIGURATION`, `SECURITY`, `UNINSTALL`, `USAGE-EXAMPLES`, `TROUBLESHOOTING`, `FAQ`, each also in `docs/fr/`.
- `test/docs.test.mjs` fails when a setting of `config/fmg-mcp.json`, an environment variable, a bridge setting, an npm script, a tool or an export format has no explanation, when a relative link is broken, when a page is not linked from the README, or when a French page is missing or differs in structure.
- Drafted by Antigravity (Gemini 3.8 Flash, medium) and translated the same way, then fact-checked by a second Antigravity pass (high effort, read-only). The 19 discrepancies it found were fixed: a quoted error message that did not exist, a wrong seed type, an environment variable that was a page global, undo history described as in memory (it is on disk), claims about untested systems (a "Tested on" note now heads each page), an `export` command that fails on Windows, and the `npm run build:azgaar` hint in two error messages (now `npm run setup`). `npm run doctor` now removes its own throw-away browser profile.
- Not verified: macOS and Linux instructions in the new pages (marked untested).

## 1.2.2

**Plain words:** The README now explains that the map window is visible by default (you watch the AI work live) and how to hide it.

**Technical:**
- Documentation only: `browser.headless` (config) / `FMG_HEADLESS` (environment), default visible.

## 1.2.1

**Plain words:** Fixes found by an independent test run: the Claude Code command now carries the text-only setting, the installer no longer prints a security warning, and the README says more about Node, Claude Desktop and a stuck browser window.

**Technical:**
- `claude mcp add` printed by `npm run register -- --text-only` now includes `--env FMG_TEXT_ONLY=1` (test added). The installer starts npm and vite through Node, without a shell (no DEP0190 warning, no argument quoting). The failed-download error now says what to try. README: Node version, automatic Claude Desktop connection and `--no-register`, command-line install, leftover-Chrome troubleshooting.
- Checked independently by Antigravity (Gemini 3.8 Flash, medium effort) on a fresh clone of the published repository: 43 checks, all passed, including exports (svg, png, jpeg, json, geojson, csv, map, tiles), settings, regenerate + undo, interface tools and rapid concurrent calls. The installer now unpacks with Windows' own `tar.exe` and a relative archive name (found while re-testing from Git Bash, where Git's GNU tar read `C:` as a machine name). Its fourth finding (paths with spaces unquoted) did not reproduce: they are quoted.

## 1.2.0

**Plain words:** The AI can now do much more than edit borders: it can choose which layers are drawn (for example only the heightmap and the cultures) and export pictures and data to files, set how new maps are generated, run any of Azgaar's own actions, and operate Azgaar's screens like a person, so almost everything Azgaar offers is within its reach.

**Technical:**
- `map_export`: SVG, PNG, JPEG, PNG tiles, `.map`, JSON (4 kinds), GeoJSON (5), CSV (9), by calling Azgaar's own export code and collecting the browser download in `exports/` (new `exportsDir`, `limits.exportTimeoutMs` in config). `only_layers` / `layer_preset` choose what is drawn; `map_layers` gained `only` and `preset`.
- `map_menu`: Azgaar's own action list (`MAP_COMMANDS`: editors, overviews, `regenerate*`, charts), run with the interface's confirmation skipped because the undo snapshot is taken first (dropped when nothing changed). Actions that need a file picker or replace the map are refused with a pointer to the right tool.
- `map_ui`: list/find/get/click/set/close_dialogs/upload on dialogs, the side menu or the whole page, by reference, id, selector or visible text (best match: exact own text, then control label, then shortest partial); `upload` answers file pickers (tried by hand with the Heightmap image converter).
- `map_options` and `map_file new options`: Azgaar's typed settings, validated by its own schema; values are **pinned** the way its lock icons do, because a new map re-rolls unpinned settings (found by test: asking for 5 states gave 17). `release` forgets pins.
- Verified on Windows 10: 25 end-to-end tests with a real MCP client cover exports (each family, with the layers on screen), layer presets, regenerate + undo, editors and fields, choosing a template through its dialog, validated and pinned generation settings. Not covered by automated tests: the image converter upload, PNG tiles, the 3D views.

## 1.1.0

**Plain words:** It now works with any AI program that supports MCP (Cline, Codex, Hermes, Cursor, LM Studio...) and any model, including models that cannot see images: they get the map drawn in characters.

**Technical:**
- `npm run register` prints ready-to-paste settings (JSON, TOML, YAML, command line) for Claude Desktop, Claude Code, Cline, Cursor, Gemini CLI, LM Studio, Zed, Codex, Hermes Agent and Continue, with absolute paths; `--client <name> --write` edits the JSON ones (backup first, refuses files that are not plain JSON); `--text-only` adds `FMG_TEXT_ONLY=1`. Locations and syntax come from each client's documentation (researched, not tested on those clients).
- Text-only mode (`view.textOnly`, `FMG_TEXT_ONLY=1`, or `text_map: true` on `map_view`): no tool returns an image; `map_view` and `map_apply view` return a character map (`FMG_AGENT.textMap`: sea, lake, one symbol per state, capitals, key, coordinates of the area). Covered by an end-to-end test (no image part, requested size, key, bad size refused) and register tests (TOML/YAML/JSON output).
- Tests no longer depend on one map: the fixed seed is now `333`, and the test states are picked from the generated map instead of being found by name. `npm run check` and the compatibility CI pass with it.

## 1.0.0

**Plain words:** The first public release. Double-click `install.bat`, restart Claude, and ask it to show you the map. `update.bat` brings the newest Azgaar safely, and keeps your current one if the new one does not work.

**Technical:**
- MCP server (up to 13 tools; the raw-script one is off by default) driving a visible Chrome/Edge window on Azgaar's Fantasy Map Generator; a typed in-page bridge (`window.FMG_AGENT`) with 32 edit commands, 10 selection shapes, screenshots with annotations, undo/redo, autosave and automatic rollback of a failed edit.
- Azgaar is no longer copied into the repository: `npm run setup` downloads the tested version (`known-good.json`), applies the patches by pattern (`scripts/azgaar.mjs`: bridge, six exported internals, two small upstream fixes, offline fonts) and builds it. A patch the bridge needs that cannot be applied marks that Azgaar version as incompatible instead of producing a broken build.
- `npm run update` builds the newest release (or `--edge`, `--ref X`) beside the current one, runs `npm run compat` (seed-independent end-to-end check of the bridge) and swaps only on success; otherwise the current version stays. Verified against the tested version and against Azgaar's development branch on Windows 10 (Node 25, Chrome).
- `npm run doctor` self-test, `npm run register` (Claude Desktop config with backup, Claude Code command), `npm run check` (types, lint, layer and hard-coded-value rules, 19 end-to-end tests with a real MCP client).
- Not verified: macOS and Linux installers (`install.sh`), Microsoft Edge as the only browser.
