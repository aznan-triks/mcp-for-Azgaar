// User journey, end to end (< 1 min): the server started exactly as an AI client starts it (scripts/start.mjs over stdio),
// a real MCP client renames a state and saves, the saved .map is read back from disk, a bad edit is refused and changes nothing.
// Fails on any page error, blocked outside request, startup warning or error line in the server log.
// Browser always without a window (throwaway config), throwaway port, maps and profile: the user's config and maps are never touched.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = join(import.meta.dirname, "..");
const NAME = "Parcoursland";
const started = Date.now();
const work = mkdtempSync(join(tmpdir(), "fmg-parcours-"));
const mapsDir = join(work, "maps");

const cfg = JSON.parse(readFileSync(join(ROOT, "config", "fmg-mcp.json"), "utf8"));
cfg.browser.headless = true; // the author plays on this machine: never a window
cfg.browser.channel = process.env.FMG_TEST_CHANNEL ?? (process.env.FMG_TEST_CHROMIUM ? null : "chrome");
cfg.browser.executablePath = process.env.FMG_TEST_CHROMIUM ?? null;
cfg.browser.args = (process.env.FMG_TEST_ARGS ?? "").split(",").filter(Boolean);
cfg.browser.viewport = { width: 1280, height: 720 };
cfg.server.port = 0;
cfg.map = { ...cfg.map, seed: "trois", width: 1280, height: 720 };
const configFile = join(work, "config.json");
writeFileSync(configFile, JSON.stringify(cfg));

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(ROOT, "scripts", "start.mjs")], // the entry point npm run register gives to AI clients
  env: { ...process.env, FMG_CONFIG: configFile, FMG_MAPS_DIR: mapsDir, FMG_EXPORTS_DIR: join(work, "exports"), FMG_PROFILE_DIR: join(work, "profile"), FMG_HEADLESS: "1" },
  stderr: "pipe"
});
let log = "";
transport.stderr?.on("data", d => (log += d));
const client = new Client({ name: "parcours", version: "0" });

const call = (name, args = {}) => client.callTool({ name, arguments: args });
const json = r => JSON.parse(r.content.find(p => p.type === "text")?.text ?? "null");
const ok = async (name, args = {}) => {
  const r = await call(name, args);
  assert.ok(!r.isError, `${name} failed: ${r.content[0]?.text}`);
  return r;
};
const step = msg => console.log(`  ok  ${msg} (${((Date.now() - started) / 1000).toFixed(1)} s)`);

try {
  await client.connect(transport);
  await ok("map_file", { action: "new", seed: "trois", width: 1280, height: 720 });
  const state = json(await ok("map_summary")).states[0];
  assert.ok(state && state.name !== NAME, "the seeded map has states");

  // 1. Main path: edit through MCP, save, read the file the user keeps back from disk.
  await ok("map_apply", { command: "rename", params: { kind: "state", id: state.id, name: NAME } });
  await ok("map_file", { action: "save", name: "parcours" });
  const saved = readFileSync(join(mapsDir, "parcours.map"), "utf8");
  assert.ok(saved.includes(NAME), `the saved map on disk must contain the new state name "${NAME}"`);
  assert.ok(json(await ok("map_summary")).states.some(s => s.id === state.id && s.name === NAME), "the summary shows the new name");
  step(`state ${state.id} renamed "${NAME}", saved, read back from disk`);

  // 2. Error case: a bad parameter is refused with a clear message and changes nothing.
  const undoBefore = json(await ok("map_undo", { action: "list" })).undoable.length;
  const bad = await call("map_apply", { command: "rename", params: { kind: "state", id: state.id, nme: "Typo" } });
  assert.ok(bad.isError, "a bad parameter must be refused");
  assert.match(bad.content[0]?.text ?? "", /unknown parameter "nme"/);
  assert.equal(json(await ok("map_undo", { action: "list" })).undoable.length, undoBefore, "a refused edit leaves no undo entry");
  assert.ok(json(await ok("map_summary")).states.some(s => s.id === state.id && s.name === NAME), "a refused edit changes nothing");
  step("bad parameter refused clearly, map unchanged");

  // 3. Clean console and log.
  const status = json(await ok("map_status"));
  assert.deepEqual(status.pageErrors, [], "no error in the map page");
  assert.deepEqual(status.blockedOutsideRequests, [], "no request outside the computer");
  assert.deepEqual(status.startupWarnings, [], "no startup warning");
  await client.close();
  const errors = log.split("\n").filter(l => /error|fail|warning/i.test(l));
  assert.deepEqual(errors, [], "server log has no error line");
  step("page console and server log clean");
  console.log(`PARCOURS OK in ${((Date.now() - started) / 1000).toFixed(1)} s`);
} catch (err) {
  await client.close().catch(() => {});
  console.error(`PARCOURS FAILED: ${err instanceof Error ? err.message : err}\n--- server log ---\n${log}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
