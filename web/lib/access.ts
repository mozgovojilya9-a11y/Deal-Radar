import { NextResponse, type NextRequest } from "next/server";
import { kvConfigured } from "./kv";
import { paddleConfigured, recordForCustomer } from "./paddle";
import { readSession, SESSION_COOKIE, sessionsConfigured } from "./session";
import { accessFrom, hasFullAccess, subscriptionFrom, type Access, type PaddleRecord, type Subscription } from "./subscription";
import { starTransactions } from "./telegram-bot";
import { verifyInitData } from "./telegram-auth";

/**
 * The paywall is on only when explicitly enabled and a way to pay is configured: Telegram Stars
 * (bot token) and/or Paddle (keys plus a session secret). Upstash keeps Paddle caches and ids.
 * Until then the app stays open exactly as before.
 */
export function paywallEnabled(): boolean {
  const stars = Boolean(process.env.TELEGRAM_TOKEN);
  const paddle = paddleConfigured() && sessionsConfigured();
  return process.env.PAYWALL_ENABLED === "1" && kvConfigured() && (stars || paddle);
}

export function requestInitData(request: NextRequest, body?: { initData?: unknown }): string {
  return (typeof body?.initData === "string" ? body.initData : "") || request.headers.get("x-telegram-init-data") || "";
}

export function telegramUser(initData: string): string | null {
  const token = process.env.TELEGRAM_TOKEN;
  return token ? verifyInitData(initData, token) : null;
}

/** Who is asking: a Telegram user (Mini App), a Paddle customer (this device's session), or both. */
export type Viewer = { telegramId: string | null; customerId: string | null };

export function viewerOf(request: NextRequest, body?: { initData?: unknown }): Viewer {
  return {
    telegramId: telegramUser(requestInitData(request, body)),
    customerId: readSession(request.cookies.get(SESSION_COOKIE)?.value),
  };
}

const memo = new Map<string, { at: number; access: Access; stars: Subscription | null; paddle: PaddleRecord | null }>();
const keyOf = (viewer: Viewer) => (viewer.telegramId || "-") + "|" + (viewer.customerId || "-");

async function sources(viewer: Viewer, fresh: boolean) {
  const [stars, paddle] = await Promise.all([
    viewer.telegramId && process.env.TELEGRAM_TOKEN ? starTransactions({ fresh }).then((rows) => subscriptionFrom(rows, viewer.telegramId as string)) : null,
    viewer.customerId && paddleConfigured() ? recordForCustomer(viewer.customerId, { fresh }) : null,
  ]);
  return { stars, paddle };
}

/** Access of a viewer from both payment sources. Before locking, both are checked again fresh. */
export async function accessOf(viewer: Viewer): Promise<{ access: Access; stars: Subscription | null; paddle: PaddleRecord | null }> {
  if (!paywallEnabled()) return { access: accessFrom({ paywall: false }), stars: null, paddle: null };
  const cached = memo.get(keyOf(viewer));
  if (cached && Date.now() - cached.at < 30_000) return cached;
  let found = await sources(viewer, false);
  let access = accessFrom({ paywall: true, ...found });
  // A payment may have reached another server instance or Paddle a moment ago.
  if (!hasFullAccess(access) && (viewer.telegramId || viewer.customerId)) {
    found = await sources(viewer, true);
    access = accessFrom({ paywall: true, ...found });
  }
  const entry = { at: Date.now(), access, ...found };
  memo.set(keyOf(viewer), entry);
  if (memo.size > 5000) memo.delete(memo.keys().next().value as string);
  return entry;
}

export function forgetAccess(viewer: Partial<Viewer>): void {
  for (const key of memo.keys()) {
    const [telegramId, customerId] = key.split("|");
    if ((viewer.telegramId && telegramId === viewer.telegramId) || (viewer.customerId && customerId === viewer.customerId)) memo.delete(key);
  }
}

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/**
 * Guard for paid API routes: null when the request may proceed, otherwise the response to return
 * (402 without a subscription, 503 when the check itself failed).
 */
export async function requireAccess(request: NextRequest, body?: { initData?: unknown }): Promise<NextResponse | null> {
  if (!paywallEnabled()) return null;
  try {
    const { access } = await accessOf(viewerOf(request, body));
    return hasFullAccess(access) ? null
      : NextResponse.json({ error: "Нужна подписка Deal Radar.", paywall: true, access }, { status: 402, headers: HEADERS });
  } catch (error) {
    console.error("access check failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Не удалось проверить подписку. Попробуйте через минуту." }, { status: 503, headers: HEADERS });
  }
}
