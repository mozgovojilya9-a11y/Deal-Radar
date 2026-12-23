import { NextRequest, NextResponse } from "next/server";
import { accessOf, paywallEnabled, viewerOf } from "@/lib/access";
import { paddleCatalog, paddleConfigured, paddleEnvironment } from "@/lib/paddle";
import { sessionsConfigured } from "@/lib/session";
import { PADDLE_PRICES, PLANS } from "@/lib/subscription";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/**
 * The caller's access and how they can pay: Stars plans inside Telegram, Paddle checkout on the
 * website and in the apps. The Paddle discount id is returned only while the first month is unused.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({})) as { initData?: string };
  const stars = Object.values(PLANS).map(({ key, stars, days, recurring, title }) => ({ key, stars, days, recurring, title }));
  if (!paywallEnabled()) return NextResponse.json({ paywall: false, access: { mode: "open" } }, { headers: HEADERS });
  const viewer = viewerOf(request, body);
  try {
    const [{ access }, catalog] = await Promise.all([accessOf(viewer), paddleConfigured() ? paddleCatalog() : null]);
    const paddle = catalog && sessionsConfigured() && process.env.PADDLE_CLIENT_TOKEN ? {
      token: process.env.PADDLE_CLIENT_TOKEN, environment: paddleEnvironment(),
      priceMonth: catalog.priceMonth, priceYear: catalog.priceYear,
      discountId: access.introAvailable ? catalog.discountFirstMonth : null,
      prices: PADDLE_PRICES,
    } : null;
    return NextResponse.json({
      paywall: true, access, telegram: Boolean(viewer.telegramId), signedIn: Boolean(viewer.customerId),
      stars: process.env.TELEGRAM_TOKEN && viewer.telegramId ? stars.filter((plan) => plan.key !== "intro" || access.introAvailable) : [],
      paddle,
    }, { headers: HEADERS });
  } catch (error) {
    console.error("subscription status failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Не удалось проверить подписку. Попробуйте через минуту." }, { status: 503, headers: HEADERS });
  }
}
