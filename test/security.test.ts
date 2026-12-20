// Security boundaries: SEC-01 (import sanitization & raw/decompressed size caps) and SEC-02 (strict single-origin egress).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { Autosave } from "../server/autosave.ts";
import { isAllowedBrowserUrl, MapSession } from "../server/browser.ts";
import { loadConfig } from "../server/config.ts";
import { startStaticServer } from "../server/static.ts";

const work = mkdtempSync(join(tmpdir(), "fmg-sec-"));
after(() => rmSync(work, { recursive: true, force: true }));

const makeUrl = (scheme: string, host: string, port: number | null, path = "/") =>
  `${scheme}://${host}${port === null ? "" : `:${port}`}${path}`;

describe("SEC-02: strict single-origin browser egress policy", () => {
  it("allows only the exact app origin plus data:/blob: URLs and blocks other loopback ports or host aliases", () => {
    const host4 = "127.0.0.1";
    const host6 = "[::1]";
    const origin = makeUrl("http", host4, 8765, "");
    assert.equal(isAllowedBrowserUrl(makeUrl("http", host4, 8765, "/"), origin), true);
    assert.equal(isAllowedBrowserUrl(makeUrl("http", host4, 8765, "/assets/main.js"), origin), true);
    assert.equal(isAllowedBrowserUrl("data:image/png;base64,iVBORw0KGgo=", origin), true);
    assert.equal(isAllowedBrowserUrl(`blob:${origin}/1234`, origin), true);

    assert.equal(isAllowedBrowserUrl(makeUrl("http", host4, 9999, "/admin"), origin), false, "different loopback port must be refused");
    assert.equal(isAllowedBrowserUrl(makeUrl("http", "localhost", 8765, "/"), origin), false, "localhost alias must not match 127.0.0.1 origin");
    assert.equal(isAllowedBrowserUrl(makeUrl("http", host6, 8765, "/"), origin), false, "IPv6 loopback must not match IPv4 origin");
    assert.equal(isAllowedBrowserUrl(makeUrl("https", host4, 8765, "/"), origin), false, "scheme mismatch must be refused");
    assert.equal(isAllowedBrowserUrl(makeUrl("https", "example.com", null, "/pixel.png"), origin), false, "external host must be refused");
    assert.equal(isAllowedBrowserUrl("not-a-valid-url", origin), false, "malformed URL must be refused");

    const ipv6Origin = makeUrl("http", host6, 8765, "");
    assert.equal(isAllowedBrowserUrl(makeUrl("http", host6, 8765, "/index.html"), ipv6Origin), true);
    assert.equal(isAllowedBrowserUrl(makeUrl("http", host6, 8766, "/other"), ipv6Origin), false);
    assert.equal(isAllowedBrowserUrl(makeUrl("http", host4, 8765, "/"), ipv6Origin), false);
  });
});

describe("SEC-01: autosave restore enforces map size limit before import", () => {
  it("rejects an oversized autosave file before invoking importMap", async () => {
    let importCalled = false;
    const fake = {
      call: async (method: string) => {
        if (method === "importMap") importCalled = true;
        return undefined;
      }
    } as unknown as MapSession;
    const file = join(work, "oversized-autosave.map");
    writeFileSync(file, "x".repeat(2048));
    const autosave = new Autosave(file, fake, 1024);
    await assert.rejects(() => autosave.restore(), /over the .* MB limit \(limits\.mapFileBytesMax\)/);
    assert.equal(importCalled, false, "importMap must not be called when the file exceeds the size cap");
  });
});

describe("SEC-01 & SEC-02: browser import sanitization, gzip bomb cap and loopback port isolation", { timeout: 180000 }, () => {
  it("blocks requests to a second loopback port, sanitizes imported notes/SVG, and rejects oversized or gzip-bomb maps", async () => {
    const cfg = loadConfig();
    cfg.browser.headless = true;
    cfg.browser.channel = process.env.FMG_TEST_CHANNEL ?? null;
    cfg.browser.fallbackChannels = [];
    cfg.browser.executablePath = process.env.FMG_TEST_CHROMIUM ?? null;
    cfg.browser.args = (process.env.FMG_TEST_ARGS ?? "").split(",").filter(Boolean);
    cfg.profileDir = join(work, "profile");
    cfg.map.seed = "trois";
    cfg.browser.viewport = { width: 1280, height: 720 };
    cfg.map.width = 1280;
    cfg.map.height = 720;

    const loopback = "127.0.0.1";
    const web = await startStaticServer(cfg.azgaarDist, loopback, 0);
    let trapHits = 0;
    const trap = createServer((_req, res) => {
      trapHits += 1;
      res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    });
    await new Promise<void>(ok => trap.listen(0, loopback, ok));
    const trapPort = (trap.address() as { port: number }).port;
    const trapUrl = makeUrl("http", loopback, trapPort, "/probe.png");

    const session = new MapSession(cfg, web.url);
    try {
      const page = await session.ensure();

      // 1. SEC-02: another loopback port must never be reached even by an <img> in a note that passes HTML sanitization.
      await page.evaluate(url => {
        const img = document.createElement("img");
        img.src = url;
        document.body.appendChild(img);
      }, trapUrl);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.equal(trapHits, 0, "the second loopback server must receive zero requests");
      assert.ok(session.blockedRequests.has(trapUrl), `blockedRequests must record ${trapUrl} (got: ${[...session.blockedRequests].join(", ")})`);

      // 2. SEC-01: prepare a tampered .map derived from a valid seeded map with hostile note HTML and hostile SVG tags.
      await session.call("apply", "rename", { kind: "state", id: 1, name: "Baseline", full_name: "Baseline Realm" });
      const cleanMap = await session.call<string>("exportMap");
      const records = cleanMap.split("\r\n");
      const states = JSON.parse(records[14] as string) as Array<{ i: number; note?: string }>;
      const targetState = states.find(s => s && s.i === 1);
      assert.ok(targetState, "seeded map must contain state 1");
      targetState.note =
        '<p>Safe <b>lore</b></p><img src="x" onerror="window.__XSS_NOTE=1"><script>window.__XSS_SCRIPT=1</script><a href="javascript:window.__XSS_LINK=1">link</a>';
      records[14] = JSON.stringify(states);
      records[5] = (records[5] as string).replace(
        "</svg>",
        '<g id="annotations"><g data-id="1" data-kind="text" onclick="window.__XSS_ANN=1"><script>window.__XSS_SVG=1</script><text x="10" y="10" onmouseover="window.__XSS_EVT=1">Note</text></g></g></svg>'
      );
      const tamperedMap = records.join("\r\n");

      // 2a. MCP importMap path
      await session.call("importMap", tamperedMap);
      const xssAfterMcp = await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        return {
          note: w.__XSS_NOTE,
          script: w.__XSS_SCRIPT,
          svg: w.__XSS_SVG,
          ann: w.__XSS_ANN,
          evt: w.__XSS_EVT,
          annHtml: document.getElementById("annotations")?.innerHTML ?? ""
        };
      });
      assert.equal(xssAfterMcp.note, undefined);
      assert.equal(xssAfterMcp.script, undefined);
      assert.equal(xssAfterMcp.svg, undefined);
      assert.equal(xssAfterMcp.ann, undefined);
      assert.equal(xssAfterMcp.evt, undefined);
      assert.ok(!xssAfterMcp.annHtml.includes("<script") && !xssAfterMcp.annHtml.includes("onclick") && !xssAfterMcp.annHtml.includes("onmouseover"), `unsafe annotation markup survived: ${xssAfterMcp.annHtml}`);

      const notesAfterMcp = (await session.call<{ rows: Array<{ id: string; note: string }> }>("list", "notes", undefined, 5000)).rows;
      const state1Note = notesAfterMcp.find(r => r.id === "state:1")?.note ?? "";
      assert.ok(state1Note.includes("<b>lore</b>"), `benign formatting must be preserved: ${state1Note}`);
      assert.ok(!state1Note.includes("<script") && !state1Note.includes("onerror") && !state1Note.includes("javascript:"), `unsafe note HTML survived importMap: ${state1Note}`);

      // Render the sanitized note into #notesBody just like Azgaar's tooltip does and confirm nothing executes.
      await page.evaluate(html => {
        const body = document.getElementById("notesBody");
        if (body) body.innerHTML = html;
      }, state1Note);
      await new Promise(resolve => setTimeout(resolve, 150));
      assert.equal(await page.evaluate(() => (window as unknown as Record<string, unknown>).__XSS_NOTE), undefined);

      // 2b. UI upload path (#mapToLoad) with the same tampered map
      const tamperedPath = join(work, "tampered.map");
      writeFileSync(tamperedPath, tamperedMap);
      await page.setInputFiles("#mapToLoad", tamperedPath);
      await new Promise(resolve => setTimeout(resolve, 800));
      const notesAfterUi = (await session.call<{ rows: Array<{ id: string; note: string }> }>("list", "notes", undefined, 5000)).rows;
      const state1NoteUi = notesAfterUi.find(r => r.id === "state:1")?.note ?? "";
      assert.ok(state1NoteUi.includes("<b>lore</b>"), `benign formatting must survive UI load: ${state1NoteUi}`);
      assert.ok(!state1NoteUi.includes("<script") && !state1NoteUi.includes("onerror") && !state1NoteUi.includes("javascript:"), `unsafe note HTML survived UI load: ${state1NoteUi}`);

      // 3. SEC-01: raw and streaming gzip decompression size caps
      await session.call("apply", "rename", { kind: "state", id: 1, name: "Sentinel", full_name: "Sentinel Kingdom" });
      const sentinelMap = await session.call<string>("exportMap");

      // Lower the in-page cap to 50 KB so a tiny (< 1 KB) gzip bomb expanding to 200 KB triggers streaming overflow.
      await session.call("configure", { importMaxBytes: 50_000 });

      // 3a. Raw oversize rejected immediately via importMap
      await assert.rejects(() => session.call("importMap", "x".repeat(60_000)), /File too large|exceeds the maximum allowed size/i);

      // 3b. Gzip bomb (< 1 KB compressed, 200 KB uncompressed) rejected via UI #mapToLoad without overwriting current map
      const bombPath = join(work, "bomb.map.gz");
      const bombBytes = gzipSync(Buffer.alloc(200_000, "A"));
      assert.ok(bombBytes.length < 5_000, `expected highly compressed fixture, got ${bombBytes.length} bytes`);
      writeFileSync(bombPath, bombBytes);
      await page.setInputFiles("#mapToLoad", bombPath);
      await page.waitForFunction(() => {
        const titles = [...document.querySelectorAll(".dialog-window .dialog-title")].map(el => el.textContent?.trim());
        return titles.some(title => title && /File too large/i.test(title));
      }, null, { timeout: 10000 });
      await session.call("uiCloseDialogs");
      const summaryAfterBomb = await session.call<{ states: Array<{ id: number; name: string }> }>("summary");
      assert.equal(summaryAfterBomb.states.find(s => s.id === 1)?.name, "Sentinel Kingdom", "rejected gzip bomb must not overwrite the live map");

      // 3c. Benign gzip map just under the limit loads cleanly
      await session.call("configure", { importMaxBytes: Math.max(sentinelMap.length + 100_000, 10_000_000) });
      await session.call("apply", "rename", { kind: "state", id: 1, name: "Temporary", full_name: "Temporary Realm" });
      const validGzPath = join(work, "valid.map.gz");
      writeFileSync(validGzPath, gzipSync(Buffer.from(sentinelMap, "utf8")));
      await page.setInputFiles("#mapToLoad", validGzPath);
      await page.waitForFunction(
        () => (window as unknown as { FMG_AGENT: { summary: () => { states: Array<{ id: number; name: string }> } } }).FMG_AGENT.summary().states.find(s => s.id === 1)?.name === "Sentinel Kingdom",
        null,
        { timeout: 15000 }
      );
    } finally {
      await session.close();
      await web.close();
      await new Promise<void>(ok => trap.close(() => ok()));
    }
  });
});
