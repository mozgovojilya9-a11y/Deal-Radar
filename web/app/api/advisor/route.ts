import { NextRequest, NextResponse } from "next/server";
import { parseDealContext, runAdvisor } from "@/lib/advisor";
import { visitorAllowed, visitorFrom } from "@/lib/visitor";
import { requireAccess } from "@/lib/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type ChatMessage = { role: "user" | "model"; text: string };
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/**
 * Product advisor. Stateless by design: the client sends only the current product's
 * temporary chat; nothing is stored server-side.
 */
export async function POST(request: NextRequest) {
  let body: { initData?: string; product?: Record<string, unknown>; messages?: ChatMessage[]; sessionId?: string };
  try { body = await request.json() as typeof body; }
  catch { return NextResponse.json({ error: "Некорректный запрос." }, { status: 400, headers: HEADERS }); }

  // Telegram users and web visitors (installed app, browser) alike; the web has stricter limits.
  const visitor = visitorFrom(request, body.initData || "");
  const denied = await requireAccess(request, body);
  if (denied) return denied;
  if (!visitorAllowed(visitor, "advisor", { perMinute: 10, webPerMinute: 4, webPerDay: 30 })) {
    return NextResponse.json({ error: visitor.telegram ? "Слишком много вопросов. Попробуй через минуту." : "Лимит вопросов AI для веб-версии: до 4 в минуту и 30 в день." }, { status: 429, headers: HEADERS });
  }

  const context = body.product && typeof body.product === "object" ? parseDealContext(body.product) : null;
  if (!context) return NextResponse.json({ error: "Не передан товар для консультации." }, { status: 400, headers: HEADERS });

  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((message): message is ChatMessage => Boolean(message) && (message.role === "user" || message.role === "model") && typeof message.text === "string")
    .slice(-8)
    .map((message) => ({ role: message.role, text: message.text.slice(0, 800) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "Напиши вопрос о товаре." }, { status: 400, headers: HEADERS });
  }

  try {
    const report = await runAdvisor(context, messages);
    return NextResponse.json({ report, listingId: context.listingId, sessionId: String(body.sessionId || "").slice(0, 80) }, { headers: HEADERS });
  } catch (error) {
    console.error("Deal Radar advisor failed:", error);
    return NextResponse.json({ error: "Не удалось собрать данные по товару. Попробуй ещё раз." }, { status: 502, headers: HEADERS });
  }
}
