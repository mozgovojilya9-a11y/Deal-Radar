import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { invoicePayload } from "../lib/subscription";

const TOKEN = "123:test";
Object.assign(process.env, {
  TELEGRAM_TOKEN: TOKEN, PAYWALL_ENABLED: "1", UPSTASH_REDIS_REST_URL: "https://kv.test", UPSTASH_REDIS_REST_TOKEN: "t",
  PADDLE_API_KEY: "pdl_test", PADDLE_CLIENT_TOKEN: "test_client", SESSION_SECRET: "session-secret-for-tests",
});

const now = new Date().toISOString();
const feed = { valuationVersion: 2, updatedAt: now, scannedAt: now, deals: [{
  listing_id: "m1", title: "PS5 Slim", description: "", price: 300, market_price: 450, discount: 0.33, category_key: "ps5", category_label: "PS5",
  listing_url: "https://www.marktplaats.nl/v/m1", detected_at: now, posted_at: now, active: true, status: "good", estimated_profit: 60, profit_roi: 0.3 }] };
const kv = new Map<string, string>();
let transactions: unknown[] = [];
const paddleCalls: string[] = [];
const CUSTOMER = "ctm_" + "a".repeat(26);
const OTHER = "ctm_" + "b".repeat(26);
const ends = new Date(Date.now() + 20 * 86_400_000).toISOString();
const paddleSubscriptions: Record<string, unknown[]> = {
  [CUSTOMER]: [{ id: "sub_1", status: "active", customer_id: CUSTOMER, current_billing_period: { starts_at: now, ends_at: ends }, scheduled_change: null,
    items: [{ price: { id: "pri_month", billing_cycle: { interval: "month" } } }] }],
  [OTHER]: [{ id: "sub_2", status: "canceled", customer_id: OTHER, canceled_at: now, current_billing_period: null, items: [] }],
};
let idCounter = 0;

globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const href = String(url);
  if (href.startsWith("https://kv.test")) {
    const [command, key, value, flag] = JSON.parse(String(init?.body)) as string[];
    if (command === "SET" && (flag !== "NX" || !kv.has(key))) kv.set(key, value);
    return Response.json({ result: command === "GET" ? kv.get(key) ?? null : "OK" });
  }
  if (href.includes("api.telegram.org")) return Response.json({ ok: true, result: { transactions } });
  if (href.startsWith("https://sandbox-api.paddle.com")) {
    const path = href.slice("https://sandbox-api.paddle.com".length);
    paddleCalls.push((init?.method || "GET") + " " + path.split("?")[0]);
    if (init?.method === "POST" && /^\/(products|prices|discounts)$/.test(path)) return Response.json({ data: { id: path.slice(1, 4) + "_" + ++idCounter } });
    if (path.startsWith("/subscriptions?customer_id=")) return Response.json({ data: paddleSubscriptions[decodeURIComponent(path.split("=")[1].split("&")[0])] || [] });
    if (path === "/transactions/txn_" + "c".repeat(26)) return Response.json({ data: { id: "txn_" + "c".repeat(26), status: "completed", customer_id: CUSTOMER, subscription_id: "sub_1" } });
    if (path.startsWith("/transactions/")) return Response.json({ data: { id: path.slice(14), status: "billed", customer_id: CUSTOMER, subscription_id: null } });
    if (path.startsWith("/customers?email=")) return Response.json({ data: [{ id: CUSTOMER, email: "buyer@example.com" }] });
    if (path.startsWith("/transactions?customer_id=")) return Response.json({ data: [{ id: "txn_x", status: "completed", customer_id: CUSTOMER, subscription_id: "sub_1", invoice_number: "325-10566" }] });
    return Response.json({ error: { detail: "not mocked " + path } }, { status: 404 });
  }
  return Response.json(feed);
}) as typeof fetch;

const { GET: deals } = await import("../app/api/deals/route");
const { POST: subscription } = await import("../app/api/subscription/route");
const { GET: setup } = await import("../app/api/paddle/setup/route");
const { POST: claim } = await import("../app/api/paddle/claim/route");
const { POST: restore } = await import("../app/api/paddle/restore/route");
const { createSession } = await import("../lib/session");

function initData(userId: number): string {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: userId }) });
  const check = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => k + "=" + v).join("\n");
  params.set("hash", createHmac("sha256", createHmac("sha256", "WebAppData").update(TOKEN).digest()).update(check).digest("hex"));
  return params.toString();
}
const catalogue = async ({ telegram, cookie }: { telegram?: number; cookie?: string } = {}) => {
  const headers: Record<string, string> = {};
  if (telegram) headers["x-telegram-init-data"] = initData(telegram);
  if (cookie) headers.cookie = "dr_account=" + cookie;
  const response = await deals(new NextRequest("http://localhost/api/deals", { headers }));
  return { response, data: await response.json() };
};
const json = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });

test("without a payment the catalogue gives counts only and is never cached publicly — no free trial", async () => {
  const { response, data } = await catalogue({ telegram: 41 });
  assert.equal(data.locked, true);
  assert.deepEqual(data.deals, []);
  assert.equal(data.counts.byStatus.good, 1);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(data.access.introAvailable, true);
});

test("a Stars payment unlocks the Mini App", async () => {
  await new Promise((resolve) => setTimeout(resolve, 10_050));
  transactions = [{ id: "c1", amount: 500, date: Math.floor(Date.now() / 1000), source: { type: "user", user: { id: 43 }, invoice_payload: invoicePayload("intro", "43") } }];
  const { data } = await catalogue({ telegram: 43 });
  assert.equal(data.locked, false);
  assert.deepEqual([data.access.source, data.access.plan], ["stars", "intro"]);
});

test("Paddle setup creates product, prices and the first-month discount once", async () => {
  assert.equal((await setup(new NextRequest("http://localhost/api/paddle/setup?key=wrong"))).status, 403);
  process.env.CRON_SECRET = "cron-secret-at-least-16";
  const first = await (await setup(new NextRequest("http://localhost/api/paddle/setup?key=cron-secret-at-least-16"))).json();
  assert.equal(first.created, true);
  assert.deepEqual(paddleCalls.filter((call) => call.startsWith("POST")), ["POST /products", "POST /prices", "POST /prices", "POST /discounts"]);
  const again = await (await setup(new NextRequest("http://localhost/api/paddle/setup?key=cron-secret-at-least-16"))).json();
  assert.equal(again.created, false);
  assert.deepEqual(again.catalog, first.catalog);
  // The website now gets checkout data, with the discount while the first month is unused.
  const status = await (await subscription(json("http://localhost/api/subscription", {}))).json();
  assert.equal(status.paddle.priceMonth, first.catalog.priceMonth);
  assert.equal(status.paddle.discountId, first.catalog.discountFirstMonth);
  assert.equal(status.stars.length, 0, "Stars plans are offered only inside Telegram");
});

test("after checkout the paid transaction signs this device in; an unpaid one does not", async () => {
  const unpaid = await claim(json("http://localhost/api/paddle/claim", { transactionId: "txn_" + "d".repeat(26) }));
  assert.equal(unpaid.status, 409);
  assert.equal(unpaid.headers.get("set-cookie"), null);
  const paid = await claim(json("http://localhost/api/paddle/claim", { transactionId: "txn_" + "c".repeat(26) }));
  assert.equal(paid.status, 200);
  const cookie = /dr_account=([^;]+)/.exec(paid.headers.get("set-cookie") || "")?.[1];
  assert.ok(cookie);
  const { data } = await catalogue({ cookie });
  assert.equal(data.locked, false);
  assert.deepEqual([data.access.source, data.access.plan], ["paddle", "month"]);
});

test("another device signs in with the receipt; wrong receipts and forged cookies get nothing", async () => {
  const wrong = await restore(json("http://localhost/api/paddle/restore", { email: "buyer@example.com", receipt: "999-1" }, { "x-forwarded-for": "10.0.0.1" }));
  assert.equal(wrong.status, 404);
  const right = await restore(json("http://localhost/api/paddle/restore", { email: "Buyer@Example.com", receipt: "325 10566" }, { "x-forwarded-for": "10.0.0.2" }));
  assert.equal(right.status, 200, "spacing and case do not matter");
  const forged = createSession(CUSTOMER).replace(/.$/, (last) => last === "A" ? "B" : "A");
  assert.equal((await catalogue({ cookie: forged })).data.locked, true);
  assert.equal((await catalogue({ cookie: createSession(OTHER) })).data.locked, true, "a cancelled subscription gives no access");
});
