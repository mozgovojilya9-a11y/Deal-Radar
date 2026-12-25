"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { sellerMessage } from "@/lib/purchases";
import type { Deal } from "@/lib/deals";
import { cardSignals, demandText, marketValueOf } from "@/lib/card";
import { PriceBar, distanceOf } from "./DealCard";
import { ProductAdvisor } from "./ProductAdvisor";
import { AuthenticityBox } from "./AuthenticityBox";
import { MarketBasisBox } from "./MarketBasisBox";
import { needsAuthCheck } from "@/lib/authenticity";
import { tenureLabel } from "@/lib/seller";
import { SCORE_MAX, type ScoreParts } from "@/lib/score";
import { pricePosition, profitAt, profitSteps } from "@/lib/detail";
import { CONFIDENCE_LABEL, Icon, STATUS_LABEL, ScoreRing, ageLabel, dateLabel, euro, pct } from "./ui";

const SCORE_ROWS: Array<[keyof ScoreParts, string, string]> = [
  ["profit", "Прибыль", "чистая прибыль после торга и комиссий"],
  ["roi", "Окупаемость", "прибыль относительно вложенного"],
  ["evidence", "Доказательность", "сколько независимых цен и площадок за оценкой"],
  ["liquidity", "Ликвидность", "насколько активно модель продаётся"],
  ["freshness", "Свежесть", "как давно опубликовано объявление"],
  ["risk", "Риски", "предупреждения, одна площадка"],
];

const DEMAND_LABEL = { high: "высокий", normal: "обычный", low: "слабый" } as const;

const REFERENCE_LABEL: Record<string, string> = {
  market_blend: "новый, Marktplaats в том же состоянии, б/у в Европе",
  external_used: "независимые б/у предложения",
  new_retail: "цена нового в магазинах",
  marktplaats: "устаревшая оценка (Marktplaats)",
  web_used: "устаревшая оценка (Marktplaats)",
  insufficient_data: "недостаточно данных",
};

const REPORTS: Array<[string, string]> = [["wrong_model", "Не та модель"], ["wrong_price", "Неверная цена рынка"], ["sold", "Продано / резерв"], ["fake", "Подделка / обман"], ["other", "Другое"]];

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older WebViews */ }
  try {
    const area = document.createElement("textarea");
    area.value = text; area.style.position = "fixed"; area.style.opacity = "0";
    document.body.appendChild(area); area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  } catch { return false; }
}

export function DealDetail({ deal: initial, saved, bought, onSave, onClose, onHide, onBuy }: {
  deal: Deal; saved: boolean; bought: boolean; onSave: () => void; onClose: () => void; onHide: () => void; onBuy: (deal: Deal, paid: number) => void;
}) {
  const [showAdvisor, setShowAdvisor] = useState(false);
  const [full, setFull] = useState<Deal | null>(null);
  const [panel, setPanel] = useState<"" | "report" | "buy">("");
  const [paid, setPaid] = useState(String(initial.opening_offer_price ?? initial.price));
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [whatIf, setWhatIf] = useState(String(initial.opening_offer_price ?? initial.price));
  const deal = full ?? initial;
  // Catalogue cards arrive without description and sources: load them when the listing is opened.
  useEffect(() => {
    if (initial.description !== undefined) return;
    let cancelled = false;
    apiFetch("/api/deals?ids=" + encodeURIComponent(initial.listing_id), { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (!cancelled && data?.deals?.[0]) setFull({ ...initial, ...data.deals[0] }); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [initial]);

  async function report(kind: string) {
    setPanel("");
    onHide();
    try {
      const response = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData: window.Telegram?.WebApp?.initData || "", kind, title: deal.title, url: deal.listing_url, price: deal.price, marketValue: deal.market_value ?? null }) });
      const data = await response.json().catch(() => ({}));
      setNotice(response.ok ? "Спасибо, сообщение отправлено. Объявление скрыто." : "Объявление скрыто, но сообщение не ушло: " + (data.error || "ошибка"));
    } catch { setNotice("Объявление скрыто, но сообщение не ушло: нет связи."); }
  }

  function buy(event: React.FormEvent) {
    event.preventDefault();
    const value = Number(paid.replace(",", "."));
    if (!Number.isFinite(value) || value <= 0) { setNotice("Укажите цену покупки."); return; }
    onBuy(deal, value);
    setPanel("");
    setNotice("Добавлено в «Мои покупки».");
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; };
  }, [onClose]);

  const status = deal.status || "candidate";
  const held = needsAuthCheck(deal);
  const distance = distanceOf(deal);
  // Only independent sources are evidence; legacy Marktplaats comparables are not shown as such.
  const sources = (deal.market_sources || []).filter((source) => /^https:\/\//.test(source.url) && !/marktplaats\.nl|2dehands\.be/.test(source.url));
  const marketValue = marketValueOf(deal);
  // Warnings and authenticity have their own blocks below.
  const signals = cardSignals(deal, 9).filter((signal) => signal.key !== "flags" && signal.key !== "auth" && signal.key !== "demand");
  const resale = deal.expected_resale_price ?? null;
  const wear = deal.wear_cost ?? 0;
  // With a higher bid on the listing the seller will not take the asking price any more.
  const toPay = Math.max(deal.price, deal.best_bid ?? 0);
  const steps = resale != null ? profitSteps(toPay, resale, wear) : null;
  const whatIfValue = Number(whatIf.replace(",", "."));
  const whatIfResult = resale != null && Number.isFinite(whatIfValue) && whatIfValue > 0 ? profitAt(whatIfValue, resale, wear) : null;
  const position = pricePosition(deal.price, sources);
  const STATUS_STEP: Record<string, string> = { ...STATUS_LABEL, rejected: "Без прибыли" };
  const why = status === "candidate"
    ? deal.evaluation_reason || "Модель распознана, но сопоставимых цен пока мало — сканер перепроверит позже."
    : deal.evaluation_reason || "Цена ниже осторожной рыночной оценки, прибыль покрывает торг и комиссию.";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="detail-modal deal-modal" role="dialog" aria-modal="true" aria-label={deal.title} onClick={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={20} /></button>
        <div className="detail-layout">
        <div className="detail-photo">
          {deal.image_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={deal.image_url} alt={deal.title} referrerPolicy="no-referrer" />
            : <span>✦</span>}
        </div>
        <div className="detail-body">
          <div className="eyebrow">{deal.category_label} · {held ? "Проверить подлинность" : STATUS_LABEL[status]}</div>
          <h2>{deal.title}</h2>
          <div className={"deal-summary" + (status === "candidate" ? " muted" : "")}>
            <div className="deal-numbers">
              <div className="deal-price"><strong>{euro(deal.price, true)}</strong></div>
              {deal.estimated_profit != null ? (
                <div className={"deal-gain" + (status === "candidate" ? " muted" : "")}>
                  <strong>{deal.estimated_profit > 0 ? "+" : ""}{euro(deal.estimated_profit)}</strong>
                  <small>{held ? "если оригинал" : status === "candidate" ? "предварительно" : "чистая прибыль"}{deal.profit_roi != null ? " · " + pct(deal.profit_roi) : ""}</small>
                </div>
              ) : null}
            </div>
            {marketValue != null ? <PriceBar price={deal.price} market={marketValue} approx /> : <p className="detail-muted">Рыночная стоимость не подтверждена</p>}
            <dl className="summary-rows">
              {deal.profit_low != null ? <div><dt>Если продать дёшево</dt><dd className={deal.profit_low >= 0 ? "gain" : "loss"}>{deal.profit_low > 0 ? "+" : ""}{euro(deal.profit_low)}{deal.market_low != null ? <small>продажа по {euro(deal.market_low)}</small> : null}</dd></div> : null}
              {deal.demand ? <div><dt>Спрос</dt><dd className={deal.demand.level === "high" ? "gain" : deal.demand.level === "low" ? "loss" : ""}>{DEMAND_LABEL[deal.demand.level]}<small>{demandText(deal.demand)}</small></dd></div> : null}
              {deal.max_offer_price && (status !== "candidate" || held) ? <div><dt>Торг</dt><dd>с {euro(deal.opening_offer_price)}<small>не дороже {euro(deal.max_offer_price)}</small></dd></div> : null}
              {deal.seller ? <div><dt>Продавец</dt><dd>{tenureLabel(deal.seller.days)}<small>на Marktplaats</small></dd></div> : null}
            </dl>
            {signals.some((signal) => signal.key !== "seller") ? <ul className="signals">{signals.filter((signal) => signal.key !== "seller").map((signal) => <li key={signal.key} className={signal.tone} title={signal.hint}>{signal.text}</li>)}</ul> : null}
          </div>

          {deal.previous_price != null && deal.previous_price !== deal.price ? (
            <p className={"price-change " + (deal.price_dropped_at ? "down" : "up")}>
              {deal.price_dropped_at ? "↓ Продавец снизил цену" : "↑ Продавец поднял цену"}: {euro(deal.previous_price, true)} → {euro(deal.price, true)}
              {deal.price_dropped_at ? " · " + ageLabel(deal.price_dropped_at) : ""}
            </p>
          ) : null}

          <div className="why-box">
            <b>{held ? "Если это оригинал — выгодно, но" : status === "candidate" ? "Почему на проверке" : "Почему выгодно"}</b>
            <p>{why}</p>
          </div>

          <AuthenticityBox deal={deal} />

          {deal.warning_flags?.length ? <div className="warning-list"><strong>Обрати внимание</strong>{deal.warning_flags.map((flag) => <span key={flag}>⚠ {flag}</span>)}</div> : null}

          {(status !== "candidate" || held) && deal.max_offer_price ? (
            <div className="offer-box">
              <b>Как торговаться</b>
              <div className="offer-steps">
                <div><span>Начните с</span><strong>{euro(deal.opening_offer_price)}</strong></div>
                <div><span>Максимум</span><strong>{euro(deal.max_offer_price)}</strong></div>
              </div>
              <p>Дороже максимума сделка перестаёт быть выгодной с учётом торга при перепродаже, комиссии и расходов.</p>
              {deal.opening_offer_price ? <button type="button" className="link-button" onClick={() => { void copyText(sellerMessage(deal.title, deal.opening_offer_price as number)).then((ok) => { setCopied(ok); setNotice(ok ? "" : "Не удалось скопировать."); }); }}>{copied ? "Скопировано ✓" : "Скопировать сообщение продавцу"}</button> : null}
            </div>
          ) : null}

          {steps ? (
            <section className="calc-box" aria-label="Расчёт прибыли">
              <b>Откуда прибыль</b>
              <ol className="waterfall">
                {steps.rows.map((row) => (
                  <li key={row.key} className={row.amount < 0 ? "minus" : "plus"}>
                    <span>{row.label}<small>{row.hint}</small></span>
                    <strong>{row.amount < 0 ? "− " + euro(-row.amount, true) : euro(row.amount, true)}</strong>
                  </li>
                ))}
                <li className={"total " + (steps.profit >= 0 ? "gain" : "loss")}>
                  <span>Чистая прибыль<small>ROI {pct(steps.roi)}</small></span>
                  <strong>{euro(steps.profit, true)}</strong>
                </li>
              </ol>
              <label className="what-if">
                <span>А если купить за</span>
                <span className="what-if-input">€<input inputMode="decimal" value={whatIf} onChange={(event) => setWhatIf(event.target.value)} aria-label="Цена покупки, €" /></span>
              </label>
              {whatIfResult ? (
                <p className={"what-if-result " + (whatIfResult.profit >= 0 ? "gain" : "loss")}>
                  {whatIfResult.profit >= 0 ? "Прибыль " : "Убыток "}<strong>{euro(Math.abs(whatIfResult.profit), true)}</strong>
                  {whatIfResult.roi != null ? " · ROI " + pct(whatIfResult.roi) : ""}
                  {deal.max_offer_price && whatIfValue > deal.max_offer_price ? " · выше вашего максимума " + euro(deal.max_offer_price) : ""}
                </p>
              ) : <p className="what-if-result">Введите цену в евро.</p>}
              <p className="detail-muted">Безубыточно до {euro(steps.netSale, true)}. Перепродажа — осторожная оценка, а не гарантия.</p>
            </section>
          ) : null}

          {position ? (
            <section className="position-box" aria-label="Цена среди рынка">
              <b>{(deal.market_samples ?? 0) > position.count ? "Цена на рынке б/у · выборка " + position.count + " из " + deal.market_samples : "Цена среди " + position.count + " б/у предложений"}</b>
              <div className="position-track" aria-hidden="true">
                {position.prices.map((value, index) => <i key={index} style={{ left: position.at(value) * 100 + "%" }} />)}
                <em className="median" style={{ left: position.at(position.median) * 100 + "%" }} />
                <em className="mine" style={{ left: position.at(deal.price) * 100 + "%" }} />
              </div>
              <div className="position-scale"><span>{euro(position.axisMin)}</span><span>медиана {euro(position.median)}</span><span>{euro(position.axisMax)}</span></div>
              <p className="detail-muted">
                {position.cheaperThan === position.count
                  ? "Дешевле всех найденных предложений."
                  : "Дешевле " + position.cheaperThan + " из " + position.count + " предложений."}
                {" "}Предложения — цены объявлений, а не завершённых продаж.
              </p>
            </section>
          ) : null}

          <MarketBasisBox deal={deal} />

          {deal.deal_score != null && deal.score_parts ? (
            <details className="score-box">
              <summary><ScoreRing score={deal.deal_score} size={44} /><span><b>Балл сделки {deal.deal_score} из 100</b><small>из чего он складывается</small></span></summary>
              <ul>{SCORE_ROWS.map(([key, label, hint]) => {
                const value = deal.score_parts![key];
                const max = SCORE_MAX[key];
                return (
                  <li key={key} className={key === "risk" ? "penalty" : ""}>
                    <span>{label}<small>{hint}</small></span>
                    <i aria-hidden="true"><em style={{ width: Math.min(100, Math.abs(value / max) * 100) + "%" }} /></i>
                    <b>{key === "risk" ? (value ? "−" + Math.abs(value) : "0") : value + " / " + max}</b>
                  </li>
                );
              })}</ul>
            </details>
          ) : null}

          <details className="source-list more-facts">
            <summary>Все данные оценки</summary>
          <dl className="evidence-grid">
            <div><dt>Цена продавца</dt><dd>{euro(deal.price, true)}</dd></div>
            <div><dt>Рыночная стоимость</dt><dd>{euro(marketValue, true)}</dd></div>
            <div><dt>Прибыль / ROI</dt><dd>{deal.estimated_profit != null ? euro(deal.estimated_profit, true) + " · " + pct(deal.profit_roi) : "—"}</dd></div>
            {deal.expected_resale_price != null ? <div><dt>Ожидаемая продажа</dt><dd>{euro(deal.expected_resale_price, true)}</dd></div> : null}
            <div><dt>Новый (магазины)</dt><dd>{euro(deal.new_price, true)}</dd></div>
            <div><dt>Б/у в Европе</dt><dd>{euro(deal.used_price, true)}</dd></div>
            <div><dt>Восстановленный</dt><dd>{euro(deal.refurbished_price, true)}</dd></div>
            <div><dt>Независимых источников</dt><dd>{deal.external_sources ?? 0}{deal.external_domains ? " · сайтов " + deal.external_domains : ""}</dd></div>
            <div><dt>Надёжность</dt><dd>{CONFIDENCE_LABEL[deal.market_confidence || "none"] || "—"}</dd></div>
            <div><dt>Проверено</dt><dd>{deal.market_checked_at ? dateLabel(deal.market_checked_at) + (deal.market_stale ? " (устарело)" : "") : "—"}</dd></div>
            <div><dt>Основа оценки</dt><dd>{REFERENCE_LABEL[deal.price_reference_type || "insufficient_data"] || "—"}</dd></div>
            {deal.market_spread != null ? <div><dt>Разброс цен</dt><dd>{pct(deal.market_spread)}</dd></div> : null}
            {deal.marktplaats_samples ? <div><dt>Marktplaats (все состояния)</dt><dd>{euro(deal.marktplaats_median, true)} · {deal.marktplaats_samples} объявл.</dd></div> : null}
            <div><dt>Состояние</dt><dd>{deal.item_condition || "не указано"}</dd></div>
            <div><dt>Оценка обновлена</dt><dd>{deal.evaluated_at ? ageLabel(deal.evaluated_at) : "—"}</dd></div>
            <div><dt>Найдено</dt><dd>{dateLabel(deal.first_detected_at || deal.detected_at)}</dd></div>
            {deal.price_history && deal.price_history.length > 1 ? <div><dt>История цены</dt><dd>{deal.price_history.map((point) => euro(point.price)).join(" → ")}</dd></div> : null}
            {deal.next_check_at && status === "candidate" ? <div><dt>След. проверка</dt><dd>{dateLabel(deal.next_check_at)} {new Date(deal.next_check_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</dd></div> : null}
          </dl>
          </details>

          {deal.status_history && deal.status_history.length > 1 ? (
            <section className="timeline-box" aria-label="История оценки">
              <b>История оценки</b>
              <ol>{deal.status_history.map((row) => (
                <li key={row.at + row.status} className={"t-" + row.status}>
                  <span>{STATUS_STEP[row.status] || row.status}<small>{row.reason}</small></span>
                  <time dateTime={row.at}>{dateLabel(row.at)}</time>
                </li>
              ))}</ol>
            </section>
          ) : null}

          {sources.length ? (
            <details className="source-list">
              <summary>Магазины и б/у площадки в Европе · {sources.length}</summary>
              <ul>{sources.map((source) => (
                <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">
                  <span>{source.title || source.domain || "Источник"}</span>
                  <b>{euro(source.price ?? source.price_eur ?? null, true)}</b>
                  <small>{[source.domain || "marktplaats.nl", source.item_condition || source.condition, source.city].filter(Boolean).join(" · ")}</small>
                </a></li>
              ))}</ul>
            </details>
          ) : deal.market_basis ? null : <p className="detail-muted">Данных о цене пока мало{deal.valuation_reason ? ": " + deal.valuation_reason : ""}. Сканер перепроверит модель.</p>}
        </div>
        <div className="detail-about">
          <p className="detail-desc">{deal.description === undefined ? "Загружаю описание…" : deal.description || "Описание отсутствует в объявлении."}</p>
          <div className="detail-facts"><span>⌖ {deal.city || "Нидерланды"}{distance != null ? " · " + Math.round(distance) + " км" : ""}</span>{deal.price_type === "MIN_BID" ? <span>Торг открыт{deal.min_bid ? ": ставки от " + euro(deal.min_bid) : ""}</span> : null}{deal.bids ? <span>Ставок: {deal.bids}, лучшая {euro(deal.best_bid)}</span> : null}{deal.battery ? <span>Батарея {deal.battery}%</span> : null}{deal.views != null ? <span>{deal.views.toLocaleString("ru-RU")} просмотров{deal.favorites ? " · ♥ " + deal.favorites : ""}</span> : null}</div>

          <div className="detail-tools">
            <button type="button" className="tool-button" aria-expanded={panel === "buy"} onClick={() => setPanel(panel === "buy" ? "" : "buy")}>{bought ? "✓ Куплено" : "Я купил"}</button>
            <button type="button" className="tool-button" aria-expanded={panel === "report"} onClick={() => setPanel(panel === "report" ? "" : "report")}>Неверная оценка</button>
            <button type="button" className="tool-button" onClick={() => { onHide(); setNotice("Объявление скрыто. Вернуть можно в профиле."); }}>Скрыть</button>
          </div>
          {panel === "buy" ? (
            <form className="tool-panel" onSubmit={buy}>
              <label>За сколько купили, €<input inputMode="decimal" value={paid} onChange={(event) => setPaid(event.target.value)} autoFocus /></label>
              <button type="submit" className="primary-button">Сохранить</button>
            </form>
          ) : null}
          {panel === "report" ? <div className="tool-panel report-reasons">{REPORTS.map(([kind, label]) => <button type="button" key={kind} className="preference-chip" onClick={() => void report(kind)}>{label}</button>)}</div> : null}
          {notice ? <p className="tool-notice" role="status">{notice}</p> : null}

          {showAdvisor
            ? <ProductAdvisor key={deal.listing_id} deal={deal} />
            : <button className="advisor-toggle full-button" type="button" onClick={() => setShowAdvisor(true)}>
                <span className="advisor-toggle-mark">✳</span>
                <span><strong>Спросить AI об этом товаре</strong><small>Новая и б/у цена, прибыль, риски — с источниками</small></span>
                <span className="advisor-toggle-arrow">+</span>
              </button>}
        </div>
        </div>
          <div className="detail-actions">
            <a className="primary-button" href={deal.listing_url} target="_blank" rel="noopener noreferrer">Открыть на Marktplaats ↗</a>
            <button type="button" className={"secondary-button save-wide" + (saved ? " active" : "")} onClick={onSave} aria-pressed={saved} aria-label={saved ? "Убрать из избранного" : "В избранное"}><Icon name="heart" size={20} /><span>{saved ? "В избранном" : "В избранное"}</span></button>
          </div>
      </section>
    </div>
  );
}
