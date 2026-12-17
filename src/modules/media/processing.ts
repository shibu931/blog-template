import "server-only";
import sharp from "sharp";
import { MAX_VARIANT_WIDTH, MEDIA_WIDTHS } from "@/lib/media-url";
import { errors } from "@/server/errors";
import { MAX_UPLOAD_BYTES } from "./shared";

/**
 * Upload validation and variant generation. The declared file name and type are ignored:
 * the format comes from the file's own bytes, then sharp must decode it. Output is always
 * re-encoded (WebP), which drops metadata (EXIF GPS, comments) and any payload hidden in
 * the original. SVG and other vector or script-capable formats are not accepted.
 */
const MAX_PIXELS = 40_000_000;

export type DetectedFormat = "jpeg" | "png" | "webp" | "gif" | "avif";

export function detectFormat(b: Uint8Array): DetectedFormat | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a) return "png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "gif";
  if (ascii(4, 8) === "ftyp" && ["avif", "avis"].includes(ascii(8, 12))) return "avif";
  return null;
}

export interface ProcessedImage {
  mime: string;
  width: number;
  height: number;
  variants: { width: number; height: number; bytes: Uint8Array; format: "webp" }[];
}

export async function processImage(bytes: Uint8Array): Promise<ProcessedImage> {
  if (bytes.byteLength === 0) throw errors.validation("The file is empty.", { file: ["The file is empty."] });
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw errors.payloadTooLarge(`Images can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
  }
  const format = detectFormat(bytes);
  if (!format) {
    throw errors.validation("Upload a JPEG, PNG, WebP, GIF or AVIF image.", {
      file: ["Upload a JPEG, PNG, WebP, GIF or AVIF image."],
    });
  }

  const reject = () => errors.validation("That image could not be read.", { file: ["That image could not be read."] });
  try {
    const source = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "error" });
    const meta = await source.metadata();
    if (!meta.width || !meta.height) throw reject();
    // `rotate()` applies EXIF orientation before metadata is dropped.
    const oriented =
      meta.orientation && meta.orientation >= 5 ? { w: meta.height, h: meta.width } : { w: meta.width, h: meta.height };

    const widths = MEDIA_WIDTHS.filter((w) => w < oriented.w);
    const targets = [...widths, Math.min(oriented.w, MAX_VARIANT_WIDTH)];
    const variants: ProcessedImage["variants"] = [];
    for (const width of [...new Set(targets)]) {
      const { data, info } = await sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "error" })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      variants.push({ width: info.width, height: info.height, bytes: new Uint8Array(data), format: "webp" });
    }
    return { mime: `image/${format}`, width: oriented.w, height: oriented.h, variants };
  } catch (err) {
    if (err instanceof Error && err.name === "AppError") throw err;
    throw reject();
  }
}
