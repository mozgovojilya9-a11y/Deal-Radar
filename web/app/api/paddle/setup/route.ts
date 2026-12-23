import { NextRequest, NextResponse } from "next/server";
import { kvConfigured } from "@/lib/kv";
import { paddleConfigured, paddleEnvironment, setupPaddleCatalog } from "@/lib/paddle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One-time setup, protected by CRON_SECRET: creates the Paddle product, the €20 monthly and €200
 * yearly prices and the 50% first-month discount, and stores their ids. Safe to open again.
 * Open /api/paddle/setup?key=<CRON_SECRET>.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET || "";
  if (secret.length < 16 || request.nextUrl.searchParams.get("key") !== secret) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!paddleConfigured() || !kvConfigured()) return NextResponse.json({ ok: false, error: "Нужны PADDLE_API_KEY, PADDLE_CLIENT_TOKEN и Upstash." }, { status: 409 });
  try {
    const { catalog, created } = await setupPaddleCatalog();
    return NextResponse.json({ ok: true, environment: paddleEnvironment(), created, catalog }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "error" }, { status: 502 });
  }
}
