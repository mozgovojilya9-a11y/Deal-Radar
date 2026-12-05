import { rateAllowed, verifyInitData } from "./telegram-auth";

/**
 * Who is asking: a Telegram user (signed Mini App data) or a web visitor of the installed app or the
 * browser, who has no account and is known only by IP address.
 */
export type Visitor = { id: string; telegram: boolean };

export function visitorFrom(request: Request, initData: string): Visitor {
  const token = process.env.TELEGRAM_TOKEN;
  const telegramId = token && initData ? verifyInitData(initData, token) : null;
  if (telegramId) return { id: telegramId, telegram: true };
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
  return { id: "web:" + ip, telegram: false };
}

/**
 * Rate limit per visitor. Web visitors share the free AI and search quotas without an account, so they
 * get a stricter per-minute limit and a daily one.
 */
export function visitorAllowed(visitor: Visitor, action: string, limits: { perMinute: number; webPerMinute: number; webPerDay: number }): boolean {
  if (visitor.telegram) return rateAllowed(action + ":" + visitor.id, limits.perMinute);
  return rateAllowed(action + ":" + visitor.id, limits.webPerMinute) && rateAllowed(action + "-day:" + visitor.id, limits.webPerDay, 86_400_000);
}
