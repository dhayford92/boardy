/**
 * Image upload (browser): ask the API for a presigned PUT, send the file straight to object
 * storage (it never passes through Next or the API), then have the API verify it.
 */
import { completeAsset, createAssetUpload } from "@/lib/actions/assets";

const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_BYTES = 10 * 1024 * 1024; // mirrors ASSET_MAX_BYTES; the API enforces it regardless

export async function uploadImage(boardId: string, file: File): Promise<{ assetId: string; width: number; height: number }> {
  if (!TYPES.includes(file.type)) throw new Error("Use a PNG, JPEG, WebP or GIF image.");
  if (file.size > MAX_BYTES) throw new Error("Images can be at most 10 MB.");

  // Decoding also rejects files that aren't really images before anything is uploaded.
  let width: number;
  let height: number;
  try {
    const bitmap = await createImageBitmap(file);
    ({ width, height } = bitmap);
    bitmap.close();
  } catch {
    throw new Error("That file couldn't be read as an image.");
  }

  const ticket = await createAssetUpload(boardId, { content_type: file.type, size_bytes: file.size });
  if (ticket.error !== null) throw new Error(ticket.error);
  const put = await fetch(ticket.data.upload_url, { method: "PUT", body: file, headers: ticket.data.upload_headers });
  if (!put.ok) throw new Error("Upload to storage failed. Please try again.");

  const done = await completeAsset(ticket.data.asset_id, { width, height });
  if (done.error !== null) throw new Error(done.error);
  return { assetId: ticket.data.asset_id, width, height };
}
