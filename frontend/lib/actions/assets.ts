"use server";
import apiFetch from "@/hooks/apiFetch";
import { buildUrl } from "@/lib/constants/api-urls";
import { run } from "./types";

export interface AssetUpload {
  asset_id: string;
  upload_url: string; // presigned PUT straight to object storage
  upload_headers: Record<string, string>;
  expires_in: number;
}

export async function createAssetUpload(boardId: string, input: { content_type: string; size_bytes: number }) {
  return run(() =>
    apiFetch<AssetUpload>({
      method: "POST",
      url: buildUrl(`/client/boards/${encodeURIComponent(boardId)}/assets`, "core"),
      data: input,
      autoAuth: true,
    }),
  );
}

export async function completeAsset(assetId: string, input: { width?: number; height?: number }) {
  return run(() =>
    apiFetch<{ id: string; status: string }>({
      method: "POST",
      url: buildUrl(`/client/assets/${encodeURIComponent(assetId)}/complete`, "core"),
      data: input,
      autoAuth: true,
    }),
  );
}
