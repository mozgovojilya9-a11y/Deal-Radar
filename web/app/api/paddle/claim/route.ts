import { NextRequest, NextResponse } from "next/server";
import { forgetAccess } from "@/lib/access";
import { customerOfTransaction, paddleConfigured } from "@/lib/paddle";
import { createSession, sessionCookie, sessionsConfigured } from "@/lib/session";
import { rateAllowed } from "@/lib/telegram-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** Right after Paddle checkout: the paid transaction gives this device access to the subscription. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as { transactionId?: string };
  if (!paddleConfigured() || !sessionsConfigured()) return NextResponse.json({ error: "Оплата на сайте не настроена." }, { status: 409, headers: HEADERS });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateAllowed("claim:" + ip, 20)) return NextResponse.json({ error: "Слишком часто. Попробуйте через минуту." }, { status: 429, headers: HEADERS });
  try {
    const customerId = await customerOfTransaction(String(body.transactionId || ""));
    forgetAccess({ customerId });
    const response = NextResponse.json({ ok: true }, { headers: HEADERS });
    response.headers.append("Set-Cookie", sessionCookie(createSession(customerId)));
    return response;
  } catch (error) {
    const message = error instanceof Error && !/^Paddle /.test(error.message) ? error.message : "Не удалось подтвердить оплату. Попробуйте через минуту.";
    if (error instanceof Error && /^Paddle /.test(error.message)) console.error("paddle claim failed:", error.message);
    return NextResponse.json({ error: message }, { status: 409, headers: HEADERS });
  }
}
