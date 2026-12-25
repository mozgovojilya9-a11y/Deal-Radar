import type { Deal } from "./deals";
import { needsAuthCheck } from "./authenticity";
import { tenureLabel } from "./seller";

export type Signal = { key: string; text: string; tone: "up" | "plain" | "warn"; hint: string };

/** Market value when it rests on real evidence; old Marktplaats-only references do not count. */
export function marketValueOf(deal: Deal): number | null {
  if (deal.market_value != null) return deal.market_value;
  return ["market_blend", "external_used", "new_retail"].includes(deal.price_reference_type || "") ? deal.market_price ?? null : null;
}

export function demandText(demand: NonNullable<Deal["demand"]>): string {
  const pace = demand.days != null ? ", обычно за " + demand.days + " дн" : "";
  return "зарезервировано " + demand.reserved + " из " + demand.listed + pace;
}

/** What decides between two similar cards, most important first. Warnings always make the cut. */
export function cardSignals(deal: Deal, limit = 4): Signal[] {
  const signals: Signal[] = [];
  const profitable = deal.status === "strong" || deal.status === "good";
  const flags = deal.warning_flags?.length ?? 0;
  if (needsAuthCheck(deal)) signals.push({ key: "auth", text: "Возможна подделка", tone: "warn", hint: deal.authenticity?.reasons[0] || "Проверьте подлинность до оплаты" });
  if (profitable && deal.profit_low != null && deal.profit_low < 0) signals.push({ key: "thin", text: "Запас мал", tone: "warn", hint: "Если продать по нижней цене рынка, прибыли не будет" });
  if (flags) signals.push({ key: "flags", text: flags === 1 ? "Есть замечание" : "Замечаний: " + flags, tone: "warn", hint: deal.warning_flags!.join("; ") });
  if (deal.demand?.level === "high") signals.push({ key: "demand", text: "Быстро продаётся", tone: "up", hint: demandText(deal.demand) });
  if (deal.demand?.level === "low") signals.push({ key: "demand", text: "Спрос слабый", tone: "warn", hint: demandText(deal.demand) });
  if (deal.best_bid) signals.push({ key: "bid", text: "Ставка €" + Math.round(deal.best_bid), tone: "plain", hint: "Лучшая ставка покупателей" });
  if (profitable && deal.market_confidence === "high") signals.push({ key: "confidence", text: "Цена подтверждена", tone: "up", hint: "Рыночная цена сходится по независимым источникам" });
  if (deal.seller) signals.push({ key: "seller", text: "Продавец " + tenureLabel(deal.seller.days), tone: "plain", hint: "Сколько продавец на Marktplaats" });
  if (!deal.best_bid && deal.price_type === "MIN_BID") signals.push({ key: "bid", text: "Можно торговаться", tone: "plain", hint: "Продавец принимает ставки" });
  const warnings = signals.filter((signal) => signal.tone === "warn");
  const rest = signals.filter((signal) => signal.tone !== "warn");
  return [...warnings, ...rest].slice(0, Math.max(limit, warnings.length));
}

/** Search phrases are lower-case Dutch; brand names read better in their own spelling. */
export function modelName(name: string): string {
  const fixed = name.replace(/\bipad\b/gi, "iPad").replace(/\biphone\b/gi, "iPhone").replace(/\bmacbook\b/gi, "MacBook").replace(/\bairpods\b/gi, "AirPods")
    .replace(/\bimac\b/gi, "iMac").replace(/\bps([345])\b/gi, "PS$1").replace(/\b(?:galaxy|switch|garmin|watch|pro|air|ultra|plus)\b/gi, (word) => word.charAt(0).toUpperCase() + word.slice(1)).replace(/\bs(\d{2})\b/gi, "S$1")
    .replace(/\b(lego|dji|gps|oled|rtx|gtx)\b/gi, (word) => word.toUpperCase());
  return /^i[A-Z]/.test(fixed) ? fixed : fixed.charAt(0).toUpperCase() + fixed.slice(1);
}
