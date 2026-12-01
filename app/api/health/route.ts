import { NextResponse } from "next/server";
import { redisCommand, redisErrorCode } from "@/lib/redis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const result = await redisCommand(client => client.ping());
    if (result !== "PONG") throw new Error("Unexpected Redis response");
    return NextResponse.json({ ok: true, redis: "connected", check: "ping" }, { headers });
  } catch (error) {
    const code = redisErrorCode(error);
    console.error("[health]", code);
    return NextResponse.json({ ok: false, redis: "unavailable", code }, { status: 503, headers });
  }
}
