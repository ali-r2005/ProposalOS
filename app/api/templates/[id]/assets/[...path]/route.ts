import { NextResponse } from "next/server";
import path from "path";
import { promises as fs } from "fs";
import { loadTemplate, templatesRoot } from "@/lib/engine/core/template-loader";

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".otf": "font/otf",
  ".ttf": "font/ttf",
};

/** The template's own file or, for a single-file template, its brand's. */
async function readAsset(id: string, assetsDir: string, segments: string[]): Promise<Buffer> {
  try {
    return await fs.readFile(path.join(assetsDir, ...segments));
  } catch (error) {
    const brandDir = (await loadTemplate(id)).inline?.brandAssetsDir;
    if (!brandDir) throw error;
    return fs.readFile(path.join(brandDir, ...segments));
  }
}

/**
 * GET /api/templates/[id]/assets/[...path]
 * Serve a template's static asset (images, svg, …) so components' relative
 * `assets/...` URLs resolve in the preview. Path traversal is blocked.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; path: string[] }> }
) {
  const { id, path: segments } = await params;

  if (id.includes("..") || segments.some((s) => s.includes("..") || s.includes("/"))) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }

  const assetsDir = path.join(templatesRoot(), id, "assets");

  // Ensure the resolved path stays inside the template's assets directory.
  if (!path.resolve(assetsDir, ...segments).startsWith(path.resolve(assetsDir))) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }

  try {
    const data = await readAsset(id, assetsDir, segments);
    const ext = path.extname(segments[segments.length - 1]).toLowerCase();
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "content-type": MIME[ext] ?? "application/octet-stream",
        "cache-control": "public, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "Asset not found" }, { status: 404 });
  }
}
