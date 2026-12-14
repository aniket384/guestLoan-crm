import "server-only";
import { badRequest } from "@/lib/auth/guard";
import { MAX_UPLOAD_BYTES } from "@/lib/constants";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Verify the real file signature; the client-declared MIME type alone is not trusted. */
export function matchesImageMagic(type: string, b: Uint8Array): boolean {
  const at = (o: number, sig: number[]) => sig.every((v, i) => b[o + i] === v);
  if (type === "image/jpeg") return at(0, [0xff, 0xd8, 0xff]);
  if (type === "image/png") return at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === "image/webp") return at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]);
  return false;
}

/** Validates an uploaded image (type, size, content signature) and returns its bytes. Throws 400 on any problem. */
export async function readValidatedImage(file: File): Promise<Buffer> {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) throw badRequest("Only JPG, PNG or WEBP photos are allowed");
  if (file.size === 0) throw badRequest("File is empty");
  if (file.size > MAX_UPLOAD_BYTES) throw badRequest("Photo exceeds 10 MB");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!matchesImageMagic(file.type, buf)) throw badRequest("File content does not match its type");
  return buf;
}

export const safeFileName = (name: string) => name.replace(/[^\w.\-]+/g, "_").slice(-80) || "photo";
