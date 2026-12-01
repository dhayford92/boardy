/**
 * Profile picture upload (browser only, ADR-016).
 *
 * The chosen photo is centre-cropped to a square and redrawn as a 256x256 PNG before upload.
 * That keeps avatars small and uniform, and re-encoding drops all metadata (EXIF, including
 * GPS location) from phone photos. The PNG goes straight to storage via a presigned PUT, then
 * the API verifies it.
 */
import { completeAvatar, createAvatarUpload } from "@/lib/actions/profile";
import type { User } from "@/lib/models";

const SIZE = 256;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_INPUT_BYTES = 20 * 1024 * 1024; // the original photo; the upload itself is far smaller

export const AVATAR_ACCEPT = ACCEPTED.join(",");

async function toSquarePng(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file); // also rejects files that aren't really images
  } catch {
    throw new Error("That file couldn't be read as an image.");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser couldn't process the image.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("Your browser couldn't process the image.");
  return png;
}

/** Upload `file` as the signed-in user's avatar; resolves to the updated profile. */
export async function uploadAvatar(file: File): Promise<User> {
  if (!ACCEPTED.includes(file.type)) throw new Error("Use a PNG, JPEG, WebP or GIF image.");
  if (file.size > MAX_INPUT_BYTES) throw new Error("That image is too large (20 MB max).");
  const png = await toSquarePng(file);

  const ticket = await createAvatarUpload();
  if (ticket.error !== null) throw new Error(ticket.error);
  if (png.size > ticket.data.max_bytes) throw new Error("That image is too detailed to use as an avatar.");
  const put = await fetch(ticket.data.upload_url, { method: "PUT", body: png, headers: ticket.data.upload_headers });
  if (!put.ok) throw new Error("Upload to storage failed. Please try again.");

  const done = await completeAvatar(ticket.data.avatar_id);
  if (done.error !== null) throw new Error(done.error);
  return done.data;
}
