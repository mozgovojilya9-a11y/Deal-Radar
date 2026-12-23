import { NextRequest, NextResponse } from "next/server";
import { portalUrl, recordForCustomer } from "@/lib/paddle";
import { readSession, SESSION_COOKIE } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** A temporary link to Paddle's customer portal: change payment method, invoices, cancel. */
export async function POST(request: NextRequest) {
  const customerId = readSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!customerId) return NextResponse.json({ error: "На этом устройстве нет входа в подписку." }, { status: 401, headers: HEADERS });
  try {
    const record = await recordForCustomer(customerId);
    return NextResponse.json({ url: await portalUrl(customerId, record?.subscriptionId) }, { headers: HEADERS });
  } catch (error) {
    console.error("paddle portal failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Не удалось открыть кабинет Paddle. Попробуйте позже." }, { status: 502, headers: HEADERS });
  }
}
