/**
 * Deal Radar subscription: Telegram Stars inside Telegram, Paddle on the website and the apps.
 *
 * Stars: who paid is read from the bot's Star transactions (getStarTransactions). Telegram allows a
 * subscription period of exactly 30 days, so the yearly plan and the half-price first month are
 * one-time payments for 365 and 30 days. Paddle: the subscription's own status at Paddle decides.
 * There is no free trial: access starts with the first payment.
 */

export type PlanKey = "intro" | "month" | "year";
export type Plan = { key: PlanKey; stars: number; days: number; recurring: boolean; title: string; description: string };

export const PLANS: Record<PlanKey, Plan> = {
  intro: { key: "intro", stars: 500, days: 30, recurring: false, title: "Deal Radar · первый месяц −50%",
    description: "Первые 30 дней за полцены, без автопродления. Дальше — месяц или год по обычной цене." },
  month: { key: "month", stars: 1000, days: 30, recurring: true, title: "Deal Radar · месяц",
    description: "Все выгодные сделки сразу, уведомления в Telegram, поиск модели и AI-советник. Продлевается каждые 30 дней, отмена в любой момент." },
  year: { key: "year", stars: 10000, days: 365, recurring: false, title: "Deal Radar · год",
    description: "365 дней полного доступа одним платежом, без автопродления." },
};
/** Paddle prices in euro cents; the first month of the monthly plan is half price. */
export const PADDLE_PRICES = { month: 2000, year: 20000, firstMonthDiscountPercent: 50 } as const;
/** Telegram accepts only this subscription period. */
export const SUBSCRIPTION_PERIOD = 2_592_000;

const DAY = 86_400;

/** Invoice payload: plan and buyer, so a payment can always be matched to the right user. */
export function invoicePayload(plan: PlanKey, userId: string): string {
  return "dr1:" + plan + ":" + userId;
}

export function parsePayload(payload: unknown): { plan: PlanKey; userId: string } | null {
  const match = typeof payload === "string" ? payload.match(/^dr1:(intro|month|year):(\d{1,20})$/) : null;
  return match ? { plan: match[1] as PlanKey, userId: match[2] } : null;
}

/** The subset of a Bot API StarTransaction this module reads. */
export type StarTransaction = {
  id: string;
  amount: number;
  date: number;
  source?: { type: string; transaction_type?: string; user?: { id: number }; invoice_payload?: string; subscription_period?: number };
  receiver?: { type: string; user?: { id: number } };
};

export type Subscription = {
  active: boolean;
  plan: PlanKey | null;
  /** End of paid access (ISO), the latest of all payments. */
  until: string | null;
  recurring: boolean;
  /** telegram_payment_charge_id of the latest monthly payment, needed to cancel renewal. */
  chargeId: string | null;
  payments: number;
  /** Any Stars payment ever, refunded ones included: the half-price first month is for newcomers only. */
  everPaid: boolean;
};

/**
 * Paid access of one user from the bot's Star transactions. A payment counts only when its payload
 * names this user and the amount covers the plan. A refund to the user (an outgoing transaction)
 * cancels that user's latest earlier payment of the same amount.
 */
export function subscriptionFrom(transactions: StarTransaction[], userId: string, now = Date.now()): Subscription {
  const sorted = [...transactions].sort((a, b) => a.date - b.date);
  const payments: Array<{ tx: StarTransaction; plan: Plan; end: number; refunded: boolean }> = [];
  for (const tx of sorted) {
    const source = tx.source;
    if (source?.type === "user" && String(source.user?.id) === userId) {
      const payload = parsePayload(source.invoice_payload);
      if (!payload || payload.userId !== userId) continue;
      const plan = PLANS[payload.plan];
      if (tx.amount < plan.stars) continue;
      const seconds = plan.recurring ? (source.subscription_period || SUBSCRIPTION_PERIOD) : plan.days * DAY;
      payments.push({ tx, plan, end: (tx.date + seconds) * 1000, refunded: false });
    } else if (tx.receiver?.type === "user" && String(tx.receiver.user?.id) === userId) {
      const refunded = [...payments].reverse().find((row) => !row.refunded && row.tx.date <= tx.date && row.tx.amount === Math.abs(tx.amount));
      if (refunded) refunded.refunded = true;
    }
  }
  const valid = payments.filter((row) => !row.refunded);
  const latest = valid.reduce<(typeof valid)[number] | null>((best, row) => !best || row.end > best.end ? row : best, null);
  const lastMonthly = [...valid].reverse().find((row) => row.plan.recurring) ?? null;
  return {
    active: Boolean(latest && latest.end > now),
    plan: latest?.plan.key ?? null,
    until: latest ? new Date(latest.end).toISOString() : null,
    recurring: Boolean(latest?.plan.recurring),
    chargeId: lastMonthly?.tx.id ?? null,
    payments: valid.length,
    everPaid: payments.length > 0,
  };
}

/** A Paddle subscription as last read from Paddle. */
export type PaddleRecord = {
  subscriptionId: string;
  customerId: string;
  /** Paddle status: active, trialing, past_due, paused or canceled. */
  status: string;
  plan: "month" | "year";
  /** End of the current billing period (ISO). */
  endsAt: string | null;
  /** Cancellation scheduled for the end of the period. */
  canceling: boolean;
  checkedAt: number;
};

/** Paddle retries a failed renewal for a while: a past-due subscription keeps access for 3 days. */
const PAST_DUE_GRACE_MS = 3 * DAY * 1000;

export function paddleActive(record: PaddleRecord | null, now = Date.now()): boolean {
  if (!record || !["active", "trialing", "past_due"].includes(record.status)) return false;
  if (!record.endsAt) return true;
  return Date.parse(record.endsAt) + (record.status === "past_due" ? PAST_DUE_GRACE_MS : 0) > now;
}

export type Access = {
  /** open: paywall switched off; subscribed: paid access; locked: overview and plans only. */
  mode: "open" | "subscribed" | "locked";
  source: "stars" | "paddle" | null;
  until: string | null;
  plan: PlanKey | null;
  recurring: boolean;
  /** A Paddle cancellation is scheduled: access ends at `until`. */
  canceling: boolean;
  /** May still buy the half-price first month (never paid before). */
  introAvailable: boolean;
};

/** Access from both payment sources; the one that lasts longer wins. */
export function accessFrom({ paywall, stars = null, paddle = null, now = Date.now() }: {
  paywall: boolean; stars?: Subscription | null; paddle?: PaddleRecord | null; now?: number;
}): Access {
  const introAvailable = !stars?.everPaid && !paddle;
  const base = { introAvailable, canceling: false };
  if (!paywall) return { ...base, mode: "open", source: null, until: null, plan: null, recurring: false };
  const starsAccess = stars?.active ? { source: "stars" as const, until: stars.until, plan: stars.plan, recurring: stars.recurring, canceling: false } : null;
  const paddleAccess = paddle && paddleActive(paddle, now)
    ? { source: "paddle" as const, until: paddle.endsAt, plan: paddle.plan, recurring: !paddle.canceling, canceling: paddle.canceling } : null;
  const best = [starsAccess, paddleAccess].filter((row): row is NonNullable<typeof row> => Boolean(row))
    .sort((a, b) => (b.until ? Date.parse(b.until) : Infinity) - (a.until ? Date.parse(a.until) : Infinity))[0];
  if (best) return { ...base, mode: "subscribed", ...best };
  return { ...base, mode: "locked", source: null, until: stars?.until ?? paddle?.endsAt ?? null, plan: null, recurring: false };
}

export const hasFullAccess = (access: Access) => access.mode !== "locked";

/** Validates a checkout before Telegram charges: plan, buyer and amount must match exactly. */
export function checkoutProblem(query: { from: { id: number }; currency: string; total_amount: number; invoice_payload: string }): string | null {
  const payload = parsePayload(query.invoice_payload);
  if (!payload) return "Неизвестный счёт.";
  if (payload.userId !== String(query.from.id)) return "Этот счёт создан для другого пользователя.";
  if (query.currency !== "XTR" || query.total_amount !== PLANS[payload.plan].stars) return "Сумма счёта не совпадает с тарифом.";
  return null;
}
