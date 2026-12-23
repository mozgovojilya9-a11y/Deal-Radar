/**
 * Paddle Billing (merchant of record: Paddle collects VAT and pays out to the seller).
 * Server-side only: PADDLE_API_KEY never leaves the server. PADDLE_CLIENT_TOKEN is public by design.
 */
import { kvGetJson, kvSet } from "./kv";
import { PADDLE_PRICES, type PaddleRecord } from "./subscription";

export type PaddleCatalog = { productId: string; priceMonth: string; priceYear: string; discountFirstMonth: string };

export const paddleEnvironment = (): "production" | "sandbox" => process.env.PADDLE_ENV === "production" ? "production" : "sandbox";
export const paddleConfigured = () => Boolean(process.env.PADDLE_API_KEY && process.env.PADDLE_CLIENT_TOKEN);
// PADDLE_API_BASE exists only for local testing against a stub.
const base = () => process.env.PADDLE_API_BASE || (paddleEnvironment() === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com");
const catalogKey = () => "paddle:catalog:" + paddleEnvironment();
const recordKey = (customerId: string) => "paddle:customer:" + paddleEnvironment() + ":" + customerId;
const RECORD_TTL_MS = 10 * 60 * 1000;

export async function paddleApi<T = unknown>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const key = process.env.PADDLE_API_KEY;
  if (!key) throw new Error("PADDLE_API_KEY не настроен");
  const response = await fetch(base() + path, {
    method, headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json().catch(() => null) as { data?: T; error?: { code?: string; detail?: string } } | null;
  if (!response.ok || !data || data.data === undefined) throw new Error("Paddle " + path.split("?")[0] + ": " + (data?.error?.detail || data?.error?.code || "HTTP " + response.status));
  return data.data;
}

export const paddleCatalog = () => kvGetJson<PaddleCatalog>(catalogKey());

/**
 * Creates the product, the two prices and the first-month discount once and remembers their ids.
 * Running it again returns the stored ids and creates nothing.
 */
export async function setupPaddleCatalog(): Promise<{ catalog: PaddleCatalog; created: boolean }> {
  const existing = await paddleCatalog();
  if (existing) return { catalog: existing, created: false };
  const product = await paddleApi<{ id: string }>("POST", "/products", {
    name: "Deal Radar Pro", tax_category: "standard",
    description: "Выгодные объявления Marktplaats с оценкой рынка, разбором прибыли, поиском модели и уведомлениями.",
  });
  const price = (name: string, interval: "month" | "year", amount: number) => paddleApi<{ id: string }>("POST", "/prices", {
    product_id: product.id, name, description: "Deal Radar Pro · " + name,
    unit_price: { amount: String(amount), currency_code: "EUR" }, billing_cycle: { interval, frequency: 1 },
  });
  const month = await price("Месяц", "month", PADDLE_PRICES.month);
  const year = await price("Год", "year", PADDLE_PRICES.year);
  // A one-time discount applies only to the first transaction of the subscription: the first month.
  const discount = await paddleApi<{ id: string }>("POST", "/discounts", {
    type: "percentage", amount: String(PADDLE_PRICES.firstMonthDiscountPercent), description: "Первый месяц −50%",
    enabled_for_checkout: false, recur: false, restrict_to: [month.id],
  });
  const catalog = { productId: product.id, priceMonth: month.id, priceYear: year.id, discountFirstMonth: discount.id };
  await kvSet(catalogKey(), JSON.stringify(catalog));
  return { catalog, created: true };
}

type PaddleSubscription = {
  id: string; status: string; customer_id: string; canceled_at?: string | null;
  current_billing_period?: { starts_at: string; ends_at: string } | null;
  scheduled_change?: { action?: string; effective_at?: string } | null;
  items?: Array<{ price?: { id?: string; billing_cycle?: { interval?: string } } }>;
};

export function recordFromSubscription(subscription: PaddleSubscription, now = Date.now()): PaddleRecord {
  const interval = subscription.items?.[0]?.price?.billing_cycle?.interval;
  return {
    subscriptionId: subscription.id, customerId: subscription.customer_id, status: subscription.status,
    plan: interval === "year" ? "year" : "month",
    endsAt: subscription.current_billing_period?.ends_at ?? subscription.scheduled_change?.effective_at ?? subscription.canceled_at ?? null,
    canceling: subscription.scheduled_change?.action === "cancel", checkedAt: now,
  };
}

const STATUS_RANK: Record<string, number> = { active: 4, trialing: 3, past_due: 2, paused: 1, canceled: 0 };

/** The customer's best subscription at Paddle (active first, then the latest), cached for 10 minutes. */
export async function recordForCustomer(customerId: string, { fresh = false } = {}): Promise<PaddleRecord | null> {
  const cached = await kvGetJson<PaddleRecord | { none: true; checkedAt: number }>(recordKey(customerId));
  if (cached && !fresh && Date.now() - cached.checkedAt < RECORD_TTL_MS) return "none" in cached ? null : cached;
  const list = await paddleApi<PaddleSubscription[]>("GET", "/subscriptions?customer_id=" + encodeURIComponent(customerId) + "&per_page=50");
  const best = [...list].sort((a, b) => (STATUS_RANK[b.status] ?? -1) - (STATUS_RANK[a.status] ?? -1)
    || Date.parse(b.current_billing_period?.ends_at || "0") - Date.parse(a.current_billing_period?.ends_at || "0"))[0];
  const record = best ? recordFromSubscription(best) : null;
  await kvSet(recordKey(customerId), JSON.stringify(record ?? { none: true, checkedAt: Date.now() }), 7 * 86_400);
  return record;
}

type PaddleTransaction = { id: string; status: string; customer_id: string | null; subscription_id: string | null; invoice_number?: string | null };

/** After checkout: the customer of a paid transaction of a subscription. */
export async function customerOfTransaction(transactionId: string): Promise<string> {
  if (!/^txn_[a-z\d]{26}$/.test(transactionId)) throw new Error("Неверный номер покупки.");
  const transaction = await paddleApi<PaddleTransaction>("GET", "/transactions/" + transactionId);
  if (!transaction.customer_id || !transaction.subscription_id || !["paid", "completed"].includes(transaction.status)) {
    throw new Error("Оплата ещё не завершена. Подождите несколько секунд и попробуйте снова.");
  }
  await recordForCustomer(transaction.customer_id, { fresh: true });
  return transaction.customer_id;
}

/** Receipts are typed by hand: case, spaces and dashes do not matter ("325 10566" = "325-10566"). */
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]/g, "");

/**
 * On another device: e-mail plus the invoice number (or transaction id) from Paddle's receipt e-mail.
 * Only the buyer has that receipt, so the pair proves ownership without sending any e-mail ourselves.
 */
export async function customerFromReceipt(email: string, receipt: string): Promise<string | null> {
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(address) || !receipt.trim() || receipt.length > 80) return null;
  const customers = await paddleApi<Array<{ id: string; email: string }>>("GET", "/customers?email=" + encodeURIComponent(address));
  for (const customer of customers.filter((row) => row.email.toLowerCase() === address).slice(0, 3)) {
    const transactions = await paddleApi<PaddleTransaction[]>("GET", "/transactions?customer_id=" + customer.id + "&per_page=50");
    if (transactions.some((row) => normalize(row.id) === normalize(receipt) || (row.invoice_number && normalize(row.invoice_number) === normalize(receipt)))) {
      await recordForCustomer(customer.id, { fresh: true });
      return customer.id;
    }
  }
  return null;
}

/** Paddle's customer portal: payment method, invoices, cancellation. The link is temporary. */
export async function portalUrl(customerId: string, subscriptionId?: string): Promise<string> {
  const session = await paddleApi<{ urls: { general: { overview: string }; subscriptions?: Array<{ view_subscription?: string }> } }>(
    "POST", "/customers/" + customerId + "/portal-sessions", subscriptionId ? { subscription_ids: [subscriptionId] } : {});
  return session.urls.subscriptions?.[0]?.view_subscription || session.urls.general.overview;
}
