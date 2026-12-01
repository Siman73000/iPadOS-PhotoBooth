import { NextResponse } from "next/server";
import { getPhoto } from "@/lib/photo-store";
import { photoDisposition } from "@/lib/photo-download";
import { redisErrorCode } from "@/lib/redis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!/^[a-f0-9-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });

    const photo = await getPhoto(id);
    if (!photo) return new NextResponse("Photo not found", { status: 404 });

    return new NextResponse(Buffer.from(photo.bytes), {
      status: 200,
      headers: {
        "Content-Type": photo.meta.contentType,
        "Content-Length": String(photo.bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": photoDisposition(request.url, id),
      },
    });
  } catch (error) {
    console.error("[photos:read]", redisErrorCode(error));
    return new NextResponse("Unable to load photo", { status: 500 });
  }
}
