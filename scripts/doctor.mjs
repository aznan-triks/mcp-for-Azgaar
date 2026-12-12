// `npm run doctor`: checks everything the server needs and says what to fix. Opens a hidden browser to prove it works.
//   --headed   show the browser window during the check
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isSupportedNode, parseNode, PREFERRED_NODE_MAJOR, unsupportedNodeMessage } from "./node-version.mjs";
import { desktopConfigPath } from "./register.mjs";

let bad = 0;
const ok = msg => console.log(`  OK    ${msg}`);
const warn = msg => console.log(`  WARN  ${msg}`);
const fail = (msg, fix) => {
  bad += 1;
  console.log(`  FAIL  ${msg}${fix ? `\n        -> ${fix}` : ""}`);
};

/** Lists bridge source files under `agentSrcDir` that are newer than the built renderer (`distIndexFile`). */
export function staleBridgeSources(agentSrcDir, distIndexFile) {
  if (!existsSync(agentSrcDir) || !existsSync(distIndexFile)) return [];
  const builtAt = statSync(distIndexFile).mtimeMs;
  const walk = dir =>
    readdirSync(dir).flatMap(name => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
    });
  return walk(agentSrcDir).filter(file => statSync(file).mtimeMs > builtAt);
}

/** Config files of AI clients that may hold an entry for this server (Claude Desktop, Gemini). */
export function clientConfigFiles(home = homedir()) {
  return [desktopConfigPath(), join(home, ".gemini", "config", "mcp_config.json")];
}

/**
 * Finds client entries that launch a start.mjs which is not this copy's (D-006: a client kept pointing at the
 * other copy of the project, so fixes made here never showed up). Returns one line per stale entry.
 */
export function staleClientEntries(files, startFile) {
  const mine = resolve(startFile).toLowerCase();
  const found = [];
  for (const file of files) {
    let servers;
    try {
      servers = JSON.parse(readFileSync(file, "utf8")).mcpServers ?? {};
    } catch {
      continue; // absent or unreadable: nothing to judge
    }
    for (const [name, entry] of Object.entries(servers)) {
      const script = (entry?.args ?? []).find(a => typeof a === "string" && /[\\/]scripts[\\/]start\.mjs$/i.test(a));
      if (!script || resolve(script).toLowerCase() === mine) continue;
      found.push(`${file}: "${name}" starts ${script}, not this copy (${startFile})`);
    }
  }
  return found;
}

export async function doctor({ headed = false } = {}) {
  console.log("map-of-trois doctor\n");
  if (!isSupportedNode()) {
    fail(unsupportedNodeMessage(), "after installing a newer Node, run npm run doctor again");
    return finish();
  }
  if (parseNode().major < PREFERRED_NODE_MAJOR) warn(`Node ${process.versions.node}: works, Azgaar itself prefers Node ${PREFERRED_NODE_MAJOR}`);
  else ok(`Node ${process.versions.node}`);
  // Loaded only now: these files are TypeScript and cannot be imported by a Node that is too old.
  const { loadConfig } = await import("../server/config.ts");
  const { MapSession } = await import("../server/browser.ts");
  const { startStaticServer } = await import("../server/static.ts");

  let cfg;
  try {
    cfg = loadConfig();
    ok("config/fmg-mcp.json is valid");
  } catch (err) {
    fail(`configuration: ${err.message}`, "fix config/fmg-mcp.json (or delete your edits with git checkout config/fmg-mcp.json)");
    return finish();
  }

  const distIndex = join(cfg.azgaarDist, "index.html");
  if (!existsSync(distIndex)) {
    fail("Azgaar is not built", "run: npm run build:azgaar");
    return finish();
  }
  ok("Azgaar is built");
  const staleSrc = staleBridgeSources(join(cfg.root, "vendor", "azgaar", "src", "agent"), distIndex);
  if (staleSrc.length) warn(`${staleSrc.length} bridge source file(s) are newer than the Azgaar build — run: npm run build:azgaar`);

  try {
    mkdirSync(cfg.mapsDir, { recursive: true });
    accessSync(cfg.mapsDir, constants.W_OK);
    ok(`maps folder writable (${cfg.mapsDir})`);
  } catch {
    fail(`cannot write in ${cfg.mapsDir}`, "check the folder permissions or change mapsDir in config/fmg-mcp.json");
  }

  let web;
  try {
    web = await startStaticServer(cfg.azgaarDist, cfg.server.host, cfg.server.port);
    ok(`local port ${web.port} is free`);
  } catch (err) {
    fail(err.message, "close the other copy of the server (another AI client may be using it) or change server.port");
    try {
      web = await startStaticServer(cfg.azgaarDist, cfg.server.host, 0);
      warn(`continuing diagnostic with fallback port ${web.port} to verify browser and offline mode`);
    } catch {
      return finish();
    }
  }

  cfg.browser.headless = !headed;
  const tempProfile = mkdtempSync(join(tmpdir(), "fmg-doctor-profile-"));
  cfg.profileDir = tempProfile;
  const session = new MapSession(cfg, web.url);
  const started = Date.now();
  try {
    await session.ensure();
    const missingMethods = await session.missingBridgeMethods();
    if (missingMethods.length) fail(`built Azgaar bridge is out of date (missing: ${missingMethods.slice(0, 6).join(", ")})`, "run: npm run build:azgaar");
    else ok("bridge methods match the MCP server");
    const s = await session.call("summary");
    ok(`browser launched (${session.usedChannel ?? "custom executable"}), map generated: ${s.counts.states} states, ${s.counts.burgs} cities, ${((Date.now() - started) / 1000).toFixed(1)} s`);
    const blocked = [...session.blockedRequests];
    if (blocked.length) warn(`the map tried to reach the network (refused): ${blocked.slice(0, 3).join(", ")}`);
    else ok("no network request attempted: fully offline");
    if (session.pageErrors.length) warn(`page errors: ${session.pageErrors.slice(0, 2).join(" | ")}`);
  } catch (err) {
    fail(`browser: ${err.message}`, "install Google Chrome or Microsoft Edge, or set browser.executablePath in config/fmg-mcp.json");
  } finally {
    await session.close();
    await web.close();
    rmSync(tempProfile, { recursive: true, force: true });
  }

  const desktop = desktopConfigPath();
  try {
    const registered = existsSync(desktop) && /map-of-trois/.test((await import("node:fs")).readFileSync(desktop, "utf8"));
    if (registered) ok("registered in Claude Desktop");
    else warn("not registered in Claude Desktop (Claude Code is not checked): run npm run register");
  } catch {
    warn("could not read the Claude Desktop config");
  }
  const stale = staleClientEntries(clientConfigFiles(), join(import.meta.dirname, "start.mjs"));
  for (const line of stale) warn(`${line}. If this is not intended, run npm run register -- --desktop (Claude Desktop) or edit that entry`);
  return finish();
}

function finish() {
  console.log(bad ? `\n${bad} problem(s) to fix.` : "\nAll good.");
  return bad;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit((await doctor({ headed: process.argv.includes("--headed") })) ? 1 : 0);
}
