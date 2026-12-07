import { z } from "zod";
import type { MapSession } from "./browser.ts";

const INLINE_SHRINK_STEPS = 4; // const-ok: how many times an over-budget inline picture is halved before giving up

// The bridge owns geometry and rendering. Node only validates the wire shape and transports bytes.
export const insetSchema = z.object({
  x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number(),
  title: z.string().optional(),
  corner: z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]).optional(),
  cover: z.number().min(0.15).max(0.65).optional()
}).strict();

export async function captureInset(session: MapSession, inset: z.infer<typeof insetSchema>, width: number, height: number, format: "png" | "jpeg") {
  const pic = await session.call<{ data: string; mimeType: string; width: number; height: number; bounds: unknown; cartouche: unknown; regionRatio: number }>("renderInset", { inset, width, height, format });
  return { ...pic, bytes: Buffer.from(pic.data, "base64") };
}

/**
 * Re-encodes an already-rendered picture as a JPEG inline preview that fits `budget` bytes.
 * Starts no larger than the source (never upscales) and halves dimensions until it fits.
 */
export async function fitInlineImage(
  session: MapSession,
  base64: string,
  sourceWidth: number,
  sourceHeight: number,
  budget: number,
  jpegQuality: number,
  opts: { maxWidth?: number; maxHeight?: number; inputMimeType?: "image/png" | "image/jpeg" | "image/webp" } = {}
): Promise<{ type: "image"; data: string; mimeType: "image/jpeg" }> {
  const cap = Math.min(1, opts.maxWidth ? opts.maxWidth / sourceWidth : 1, opts.maxHeight ? opts.maxHeight / sourceHeight : 1);
  let width = Math.max(1, Math.round(sourceWidth * cap));
  let height = Math.max(1, Math.round(sourceHeight * cap));
  let small = base64;
  for (let step = 0; step < INLINE_SHRINK_STEPS; step += 1) {
    small = (
      await session.call<{ base64: string }>("downsampleImage", {
        base64,
        inputMimeType: opts.inputMimeType,
        width,
        height,
        mimeType: "image/jpeg",
        filter: "fast",
        quality: jpegQuality / 100
      })
    ).base64;
    if (Buffer.byteLength(small, "base64") <= budget) break;
    [width, height] = [Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2))];
  }
  return { type: "image", data: small, mimeType: "image/jpeg" };
}
