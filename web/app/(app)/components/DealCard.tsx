"use client";

import type { Deal } from "@/lib/deals";
import { needsAuthCheck } from "@/lib/authenticity";
import { cardSignals, marketValueOf } from "@/lib/card";
import { Icon, STATUS_LABEL, ScoreRing, dateLabel, euro, firstDate, pct } from "./ui";

export function distanceOf(deal: Deal): number | null {
  if (deal.user_distance_km != null) return deal.user_distance_km;
  return deal.distance_km != null && deal.distance_km >= 0 ? deal.distance_km : null;
}

/** The asking price against the market: the bright part is what the listing is cheaper by. */
export function PriceBar({ price, market, approx }: { price: number; market: number; approx?: boolean }) {
  const share = Math.max(4, Math.min(100, (price / market) * 100));
  return (
    <div className="price-bar">
      <div className="price-bar-track" aria-hidden="true"><i style={{ width: share + "%" }} /></div>
      <span>рынок {approx ? "≈ " : ""}{euro(market)}</span>
    </div>
  );
}

export function DealCard({ deal, saved, isNew, featured, onSave, onOpen }: { deal: Deal; saved: boolean; isNew?: boolean; featured?: boolean; onSave: () => void; onOpen: () => void }) {
  const status = deal.status || "candidate";
  const candidate = status === "candidate";
  const held = needsAuthCheck(deal);
  const market = marketValueOf(deal);
  const discount = deal.discount == null ? null : Math.max(0, Math.round(Number(deal.discount) * 100));
  const distance = distanceOf(deal);
  const drop = deal.price_dropped_at && deal.previous_price != null && deal.previous_price > deal.price ? deal.previous_price - deal.price : null;
  const signals = cardSignals(deal, featured ? 5 : 3);
  return (
    <article className={"deal-card" + (featured ? " featured" : "") + (held ? " auth-card" : candidate ? " candidate-card" : status === "good" ? " good-card" : " strong-card")}>
      <button type="button" className="image-button" onClick={onOpen} aria-label={"Открыть " + deal.title}>
        <span className="deal-image">
          {deal.image_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={deal.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
            : <span className="image-fallback" aria-hidden="true">▣</span>}
          {discount ? <span className={"discount-pill" + (candidate ? " candidate-pill" : status === "good" ? " good-pill" : "")}>{candidate ? "≈ −" : "−"}{discount}%</span> : null}
          {isNew ? <span className="fresh-pill">новое</span> : drop ? <span className="fresh-pill drop-pill">↓ {euro(drop)}</span> : null}
        </span>
      </button>
      <div className="deal-content">
        <div className="deal-meta">
          <span className={"deal-status " + (held ? "auth" : status)}>{held ? "Проверить" : STATUS_LABEL[status]}</span>
          <span className="deal-category">{deal.category_label} · {dateLabel(firstDate(deal.posted_at, deal.first_detected_at, deal.detected_at))}</span>
        </div>
        <button type="button" className="deal-title" onClick={onOpen}>{deal.title}</button>
        <div className="deal-numbers">
          <div className="deal-price"><strong>{euro(deal.price)}</strong>{drop ? <s>{euro(deal.previous_price)}</s> : null}</div>
          {deal.estimated_profit != null ? (
            <div className={"deal-gain" + (candidate ? " muted" : "")}>
              <strong>{deal.estimated_profit > 0 ? "+" : ""}{euro(deal.estimated_profit)}</strong>
              <small>{held ? "если оригинал" : candidate ? "предварительно" : deal.profit_roi != null ? "прибыль · " + pct(deal.profit_roi) : "прибыль"}</small>
            </div>
          ) : null}
        </div>
        {market != null ? <PriceBar price={deal.price} market={market} approx={candidate} /> : <p className="candidate-explanation">{deal.evaluation_reason || "Рыночная цена уточняется."}</p>}
        {signals.length ? <ul className="signals">{signals.map((signal) => <li key={signal.key} className={signal.tone} title={signal.hint}>{signal.text}</li>)}</ul> : null}
        <div className="card-footer">
          {!candidate && deal.deal_score != null ? <ScoreRing score={deal.deal_score} size={34} /> : null}
          <span className="location">{deal.city || "Нидерланды"}{distance != null ? <b className="distance"> · {Math.round(distance)} км</b> : null}</span>
          <button type="button" className={"save-button" + (saved ? " active" : "")} onClick={onSave} aria-pressed={saved} aria-label={saved ? "Убрать из избранного" : "В избранное"}><Icon name="heart" size={20} /></button>
        </div>
      </div>
    </article>
  );
}
