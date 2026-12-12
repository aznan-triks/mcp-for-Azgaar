import { mapHistory } from "@/model/map-history";
import { Services } from "@/services";
import { Dialog } from "@/ui/dialog/dialog";
import { restoreAnnotations } from "./commands/annotate";
import { config } from "./config";
import { dropSelections, restoreSelections, snapshotSelections } from "./selection";
import { AgentError } from "./types";

const BYTES_PER_MB = 1024 * 1024; // const-ok: byte-to-megabyte unit conversion
const MS_PER_SECOND = 1000; // const-ok: millisecond-to-second unit conversion

/** The exact text of a .map file for the current map. */
export async function exportMap(): Promise<string> {
  return await Services.Save.prepareMapData();
}

/**
 * Replaces the current map by the one in `text`; resolves when it is loaded and drawn.
 * `keepSelections`: the new map is the same geography (undo, redo, rollback), so selections are carried over by position.
 */
export async function importMap(text: string, keepSelections = false): Promise<void> {
  if (options.app.mode)
    throw new AgentError("Cannot load a map while Azgaar is in edit mode (close the active editor first)");
  const previousLast = mapHistory.at(-1);
  const kept = keepSelections ? snapshotSelections() : null;
  const existingAlerts = new Set(
    [...document.querySelectorAll<HTMLElement>(".dialog-content.message")].map(el => el.id).filter(Boolean)
  );
  let generated = false;
  const onGenerated = (): void => {
    generated = true;
  };
  // Listen on Azgaar's own completion event AND track the tail reference so loading still resolves when mapHistory hits its 100-entry cap.
  window.addEventListener("map:generated", onGenerated, { once: true });
  const timeoutMs = config.importTimeoutMs + Math.ceil(text.length / BYTES_PER_MB) * config.importTimeoutPerMbMs;
  try {
    Services.Load.uploadMap(new Blob([text]));
    const started = Date.now();
    while (!generated && mapHistory.at(-1) === previousLast) {
      const alertEl = [...document.querySelectorAll<HTMLElement>(".dialog-content.message")].find(
        el => el.id && !existingAlerts.has(el.id)
      );
      if (alertEl) {
        const title = alertEl.closest(".dialog-window")?.querySelector(".dialog-title")?.textContent?.trim();
        const detail = (alertEl.textContent || "").replace(/\s+/g, " ").trim();
        Dialog.close(alertEl.id);
        throw new AgentError(`Loading the map failed${title ? ` (${title})` : ""}: ${detail || "invalid map file"}`);
      }
      if (Date.now() - started > timeoutMs)
        throw new AgentError(`Loading the map timed out after ${Math.round(timeoutMs / MS_PER_SECOND)} s`);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  } finally {
    window.removeEventListener("map:generated", onGenerated);
  }
  await new Promise(resolve => setTimeout(resolve, config.settleMs));
  restoreAnnotations(text);
  // A loaded map brings its own cell numbering: selections made on the previous map would point at
  // arbitrary cells of the new one (a loaded file); undo, redo and rollback keep them, re-found by position.
  if (kept) restoreSelections(kept);
  else dropSelections();
}
