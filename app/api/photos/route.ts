import { NextResponse } from "next/server";
import { savePhoto } from "@/lib/photo-store";
import { redisErrorCode } from "@/lib/redis";
import { getPublicPhotoOrigin, photoDownloadUrl } from "@/lib/photo-download";
import { PHOTO_MAX_BYTES } from "@/lib/photo-limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 30;
const configuredLimit = Number(process.env.MAX_PHOTO_BYTES || PHOTO_MAX_BYTES);
const MAX_BYTES = Number.isSafeInteger(configuredLimit) && configuredLimit > 0
  ? Math.min(configuredLimit, PHOTO_MAX_BYTES) : PHOTO_MAX_BYTES;

export function GET() {
  return NextResponse.json({ maxPhotoBytes: MAX_BYTES }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("image/jpeg")) {
      return NextResponse.json({ error: "Only JPEG images are accepted." }, { status: 415 });
    }

    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > MAX_BYTES) {
      return NextResponse.json({ error: "Photo is too large. Please retake the photo." }, { status: 413 });
    }

    const body = new Uint8Array(await request.arrayBuffer());
    if (!body.byteLength || body.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "Invalid or oversized photo." }, { status: 413 });
    }

    if (body[0] !== 0xff || body[1] !== 0xd8 || body[body.length - 2] !== 0xff || body[body.length - 1] !== 0xd9) {
      return NextResponse.json({ error: "Invalid JPEG image." }, { status: 400 });
    }

    const header = request.headers.get("x-photo-metadata");
    if (!header) return NextResponse.json({ error: "Missing photo metadata." }, { status: 400 });

    let incoming: { width: number; height: number; kind: "single" | "strip" };
    try {
      incoming = JSON.parse(header);
    } catch {
      return NextResponse.json({ error: "Invalid photo metadata." }, { status: 400 });
    }

    if (!incoming || !Number.isFinite(incoming.width) || incoming.width < 1 || !Number.isFinite(incoming.height) || incoming.height < 1 || !["single", "strip"].includes(incoming.kind)) {
      return NextResponse.json({ error: "Invalid photo metadata." }, { status: 400 });
    }

    // Validate the guest URL before writing, so a configuration error does not create an orphan photo.
    let publicOrigin: string;
    try {
      publicOrigin = getPublicPhotoOrigin(request.url);
    } catch {
      console.error("[photos:save] PHOTO_PUBLIC_URL");
      return NextResponse.json({ error: "The public photo download domain is not configured correctly.", code: "PHOTO_PUBLIC_URL" }, { status: 503 });
    }

    const photo = await savePhoto(body, {
      contentType: "image/jpeg",
      size: body.byteLength,
      width: Math.round(incoming.width),
      height: Math.round(incoming.height),
      kind: incoming.kind,
    });

    return NextResponse.json({
      id: photo.id,
      downloadUrl: photoDownloadUrl(publicOrigin, photo.id),
      createdAt: photo.createdAt,
    });
  } catch (error) {
    const code = redisErrorCode(error);
    console.error("[photos:save]", code);
    return NextResponse.json({ error: "Could not save the photo. Please try again.", code }, { status: 503 });
  }
}
