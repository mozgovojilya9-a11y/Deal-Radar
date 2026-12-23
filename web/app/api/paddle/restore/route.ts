import { NextRequest, NextResponse } from "next/server";
import { forgetAccess } from "@/lib/access";
import { customerFromReceipt, paddleConfigured } from "@/lib/paddle";
import { createSession, sessionCookie, sessionsConfigured } from "@/lib/session";
import { rateAllowed } from "@/lib/telegram-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/** Sign in on another device with the e-mail and the invoice number from Paddle's receipt. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as { email?: string; receipt?: string };
  if (!paddleConfigured() || !sessionsConfigured()) return NextResponse.json({ error: "Оплата на сайте не настроена." }, { status: 409, headers: HEADERS });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateAllowed("restore:" + ip, 5, 15 * 60_000)) return NextResponse.json({ error: "Слишком много попыток. Попробуйте через 15 минут." }, { status: 429, headers: HEADERS });
  try {
    const customerId = await customerFromReceipt(String(body.email || ""), String(body.receipt || ""));
    if (!customerId) return NextResponse.json({ error: "Не нашли покупку с таким e-mail и номером счёта. Номер есть в письме-квитанции от Paddle." }, { status: 404, headers: HEADERS });
    forgetAccess({ customerId });
    const response = NextResponse.json({ ok: true }, { headers: HEADERS });
    response.headers.append("Set-Cookie", sessionCookie(createSession(customerId)));
    return response;
  } catch (error) {
    console.error("paddle restore failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Не удалось проверить покупку. Попробуйте через минуту." }, { status: 502, headers: HEADERS });
  }
}
