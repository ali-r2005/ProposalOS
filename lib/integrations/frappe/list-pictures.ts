import { EngineError } from "@/lib/utils/error-handler";
import { PICTURE_PREFIX, pictureLabel, pictureSlug } from "../picture-name";
import type { PicturePage, PictureQuery } from "../types";
import { frappeGet, frappeUrl } from "./client";

const PAGE_SIZE = 12;
const TIMEOUT_MS = 12_000;

/** The pictures uploaded for slides, newest first. Only public ones: the others
 *  would not show on a client's screen. */
export async function listPicturesInCrm({ search, start }: PictureQuery): Promise<PicturePage> {
  const filters = [
    ["file_name", "like", `${PICTURE_PREFIX}%`],
    ["file_url", "like", "/files/%"],
    ["is_private", "=", 0],
  ];
  const words = pictureSlug(search);
  if (words) filters.push(["file_name", "like", `${PICTURE_PREFIX}%${words}%`]);
  const query = new URLSearchParams({
    filters: JSON.stringify(filters),
    fields: JSON.stringify(["file_name", "file_url"]),
    order_by: "creation desc",
    limit_start: String(start),
    // One more, to know whether there are others.
    limit_page_length: String(PAGE_SIZE + 1),
  });
  let rows: Array<{ file_name: string; file_url: string }>;
  try {
    rows = (await frappeGet<{ data: typeof rows }>(`/api/resource/File?${query}`, { timeoutMs: TIMEOUT_MS })).data;
  } catch (error) {
    console.error("The CRM did not list the pictures:", error instanceof Error ? error.message : error);
    throw new EngineError("The CRM did not answer", 502);
  }
  return {
    pictures: rows.slice(0, PAGE_SIZE).map((row) => ({ url: frappeUrl(row.file_url), label: pictureLabel(row.file_name) })),
    next: rows.length > PAGE_SIZE ? start + PAGE_SIZE : null,
  };
}
