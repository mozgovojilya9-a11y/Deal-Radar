import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Device session for the website and the apps: a signed cookie that names the Paddle customer whose
 * subscription this device may use. Nothing secret is inside; the signature stops forgery.
 */
export const SESSION_COOKIE = "dr_account";
const MAX_AGE_SECONDS = 400 * 86_400;

const secret = () => {
  const value = process.env.SESSION_SECRET || process.env.CRON_SECRET || process.env.FEED_KEY || "";
  return value.length >= 16 ? value : "";
};
export const sessionsConfigured = () => Boolean(secret());

const sign = (payload: string) => createHmac("sha256", secret()).update("dr-session:" + payload).digest("base64url");

export function createSession(customerId: string, now = Date.now()): string {
  if (!secret()) throw new Error("SESSION_SECRET не настроен");
  const payload = Buffer.from(JSON.stringify({ c: customerId, iat: Math.floor(now / 1000) })).toString("base64url");
  return payload + "." + sign(payload);
}

/** The Paddle customer id of a valid session cookie, or null. */
export function readSession(value: string | undefined | null, now = Date.now()): string | null {
  if (!value || !secret() || value.length > 512) return null;
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload)), given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { c?: unknown; iat?: unknown };
    if (typeof data.c !== "string" || !/^ctm_[a-z\d]{26}$/.test(data.c) || typeof data.iat !== "number") return null;
    return now / 1000 - data.iat <= MAX_AGE_SECONDS ? data.c : null;
  } catch {
    return null;
  }
}

/** Set-Cookie value: httpOnly, secure, same-site, 400 days (the browser maximum). */
export function sessionCookie(value: string): string {
  return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

export const clearSessionCookie = () => `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
