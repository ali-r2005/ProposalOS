import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/context";
import { pictureFileName } from "@/lib/integrations/picture-name";
import { listPictures, storePicture } from "@/lib/integrations/registry";
import { EngineError, toErrorResponse } from "@/lib/utils/error-handler";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Below what the host accepts in one request (4.5 MB). */
const MAX_BYTES = 4 * 1024 * 1024;

/** The kind of picture, read from the file itself: its name proves nothing. SVG
 *  is refused, since one can hold a script (the Edit page sends it redrawn). */
function pictureType(bytes: Buffer): { type: string; extension: string } | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: "image/png", extension: "png" };
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { type: "image/jpeg", extension: "jpg" };
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return { type: "image/webp", extension: "webp" };
  return null;
}

/** GET /api/pictures?search=&start= — the pictures kept so far, newest first:
 *  `{ pictures: [{ url, label }], next }`. */
export async function GET(request: Request) {
  try {
    requireAuth(request);
    const query = new URL(request.url).searchParams;
    const start = Math.max(0, Math.floor(Number(query.get("start")) || 0));
    return NextResponse.json(await listPictures({ search: query.get("search") ?? "", start }));
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}

/** POST /api/pictures — keep a picture for the slides (form field `file`).
 *  Returns `{ url }`, an address anyone can open. */
export async function POST(request: Request) {
  try {
    requireAuth(request);
    if (Number(request.headers.get("content-length")) > MAX_BYTES + 10_000) throw new EngineError("The picture is too big", 413);
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new EngineError("No picture was sent", 400);
    if (file.size > MAX_BYTES) throw new EngineError("The picture is too big", 413);
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = pictureType(bytes);
    if (!kind) throw new EngineError("Only JPG, PNG and WebP pictures are accepted", 415);
    const url = await storePicture({ name: pictureFileName(file.name, randomBytes(5).toString("hex"), kind.extension), type: kind.type, bytes: new Uint8Array(bytes) });
    return NextResponse.json({ url });
  } catch (error) {
    const { message, status } = toErrorResponse(error);
    return NextResponse.json({ error: message }, { status });
  }
}
