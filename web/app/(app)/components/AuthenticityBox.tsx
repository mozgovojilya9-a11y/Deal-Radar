"use client";

import type { Deal } from "@/lib/deals";
import { AI_VERDICT_LABEL, authChecklist, needsAuthCheck } from "@/lib/authenticity";

const pct = (value: number) => Math.round(value * 100) + "%";

/** Why a listing may be a fake, what the photo review saw, and what to check before paying. */
export function AuthenticityBox({ deal }: { deal: Deal }) {
  const auth = deal.authenticity;
  const checklist = authChecklist(deal);
  const held = needsAuthCheck(deal);
  const ai = auth?.ai;
  const seller = auth?.seller;
  const showsSeller = !deal.seller && seller?.active_years != null;
  // Nothing found and nothing to check: an empty box says nothing.
  if (!held && !checklist.length && !auth?.reasons.length && !ai && auth?.risk_level !== "high" && !showsSeller) return null;
  return (
    <section className={"auth-box" + (held ? " held" : "")} aria-label="Проверка подлинности">
      <b>{held ? "⚠ Проверь подлинность перед покупкой" : "Подлинность"}</b>
      {held ? <p>Цена выглядит выгодной, но радар нашёл признаки подделки. Это не сделка, пока ты сам не проверишь товар: уведомления о ней не приходят.</p> : null}
      {auth?.reasons.length ? <ul className="auth-reasons">{auth.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      {ai ? (
        <div className="auth-ai">
          <span>Проверка фото ИИ ({ai.photos} фото): <strong className={"ai-" + ai.verdict}>{AI_VERDICT_LABEL[ai.verdict]}</strong> · риск {pct(ai.risk)}</span>
          {ai.signals.length ? <ul>{ai.signals.map((signal) => <li key={signal}>{signal}</li>)}</ul> : null}
          {ai.ask_seller.length ? <><small>Спроси у продавца</small><ul>{ai.ask_seller.map((question) => <li key={question}>{question}</li>)}</ul></> : null}
        </div>
      ) : auth && auth.risk_level === "high" ? <p className="detail-muted">Фото ещё не проверены ИИ — проверка придёт с одним из следующих сканирований.</p> : null}
      {!deal.seller && seller && seller.active_years != null ? (
        <p className="auth-seller">Продавец на Marktplaats {seller.active_years > 0 ? seller.active_years + " " + years(seller.active_years) : seller.active_since || "меньше года"}{seller.seller_type === "BUSINESS" ? " · магазин" : ""}</p>
      ) : null}
      {checklist.length ? (
        <details className="auth-checklist" open={held}>
          <summary>Что проверить при встрече</summary>
          <ol>{checklist.map((item) => <li key={item}>{item}</li>)}</ol>
        </details>
      ) : null}
    </section>
  );
}

function years(value: number): string {
  const last = value % 10, lastTwo = value % 100;
  if (last === 1 && lastTwo !== 11) return "год";
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return "года";
  return "лет";
}
