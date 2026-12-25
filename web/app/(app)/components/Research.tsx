"use client";

import { useEffect, useRef, useState } from "react";
import type { MarketValuation, ResearchProgress, SegmentStats } from "@/lib/market-research";
import { readNdjson } from "@/lib/ndjson";
import { RESEARCH_HISTORY_KEY, loadJson, readHistory, rememberQuery, storeJson } from "@/lib/saved-searches";
import type { Deal } from "@/lib/deals";
import type { SearchSettings } from "@/lib/settings";
import { radiusLabel } from "@/lib/settings";
import { tenureLabel } from "@/lib/seller";
import { euro, pct } from "./ui";

type Offer = { id: number; title: string; price: number; url: string; domain: string; segment: "new" | "used" | "refurbished"; city?: string; distanceKm?: number | null; itemCondition?: string | null; official?: boolean; estimatedProfit?: number | null; profitRoi?: number | null; maxOffer?: number | null; openingOffer?: number | null; status?: string; imageUrl?: string | null; postedAt?: string | null; warning?: string | null; sellerDays?: number | null };
type Result = {
  query: string; originalQuery?: string; corrections?: string[]; checkedAt: string; durationMs: number;
  identity: { searchName: string; aliases: string[]; modelCodes: string[] };
  location: { postcode: string; radiusKm: number } | null;
  segments: { new: SegmentStats; used: SegmentStats; refurbished: SegmentStats };
  resale: { basis: number; basisLabel: string } | null;
  valuation: MarketValuation;
  marketplace: SegmentStats;
  listings: Offer[]; offers: Offer[];
  rejected: { variants: number; accessories: number; mismatches: number; outliers: number };
  variantExamples: Array<{ title: string; price: number; url: string; reason: string }>;
  search: { queries: string[]; providers: string[]; failedProviders: string[]; pagesFetched: number; pagesWithPrices: number };
  warnings: string[];
};

const SEGMENTS = [["new", "Новые (магазины)"], ["used", "Б/у (вне Marktplaats)"], ["refurbished", "Восстановленные"]] as const;
const CONF: Record<string, string> = { high: "высокая", medium: "средняя", low: "низкая", none: "нет данных" };

const SUGGESTIONS = ["iPhone 16 Pro Max", "AirPods Pro 3", "Ray-Ban Meta Gen 2", "Sony A7 IV", "DJI Mini 4 Pro", "PlayStation 5 Slim", "Samsung OLED TV", "MacBook Air M3"];

/** A search result as a catalogue Deal, so the per-product AI advisor can open it. */
function toDeal(item: Offer, result: Result): Deal {
  const value = result.valuation.marketValue;
  return {
    listing_id: "search-" + (item.url.match(/m\d{6,}/)?.[0] || item.id), title: item.title, description: null, price: item.price,
    market_price: value, market_value: value, discount: value ? 1 - item.price / value : null, estimated_profit: item.estimatedProfit ?? null,
    profit_roi: item.profitRoi ?? null, max_offer_price: item.maxOffer ?? null, opening_offer_price: item.openingOffer ?? null, price_reference_type: value ? "external_used" : "insufficient_data",
    market_confidence: result.valuation.confidence === "high" ? "high" : result.valuation.confidence === "medium" ? "preliminary" : "none",
    market_samples: result.segments.used.count, new_price: result.valuation.newValue, used_price: result.valuation.usedValue,
    refurbished_price: result.valuation.refurbishedValue, external_sources: result.valuation.sourceCount, market_checked_at: result.checkedAt,
    market_sources: result.offers.slice(0, 12).map((offer) => ({ title: offer.title, url: offer.url, price: offer.price, domain: offer.domain, condition: offer.segment })),
    status: item.status === "strong" ? "strong" : item.status === "good" ? "good" : "candidate", category_key: "search", category_label: "Ручной поиск",
    model_group: null, city: item.city || null, distance_km: item.distanceKm ?? null, listing_url: item.url, image_url: item.imageUrl || null,
    warning_flags: [], posted_at: item.postedAt || null, detected_at: result.checkedAt, active: true, item_condition: item.itemCondition || null,
  };
}

type Progress = {
  sources: Record<string, { ok: boolean; parsed: number }>;
  marketplace: number | null;
  pages: { done: number; total: number } | null;
  kept: number;
};
const EMPTY_PROGRESS: Progress = { sources: {}, marketplace: null, pages: null, kept: 0 };
/** Sources the research asks directly; search-engine pages are counted separately. */
const SOURCE_ORDER = ["Kleinanzeigen", "Vinted", "Willhaben", "Subito", "Refurbed", "Alternate", "coolblue.nl"];

function applyProgress(current: Progress, event: ResearchProgress): Progress {
  const next = { ...current, kept: Math.max(current.kept, event.kept) };
  if (event.type === "source") next.sources = { ...current.sources, [event.label]: { ok: event.ok, parsed: event.parsed } };
  else if (event.type === "marketplace") next.marketplace = event.marketplace;
  else next.pages = { done: event.done, total: event.total };
  return next;
}

function ResearchProgressView({ progress }: { progress: Progress }) {
  // Mounted when a research starts: its own mount time is the start time.
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const seconds = Math.max(0, Math.round((now - startedAt) / 1000));
  const labels = [...SOURCE_ORDER, ...Object.keys(progress.sources).filter((label) => !SOURCE_ORDER.includes(label))];
  return (
    <div className="research-progress" role="status" aria-live="polite">
      <div className="research-loading"><span className="research-pulse" />Ищу объявления и считаю рыночную цену · {seconds} с</div>
      <ul>
        <li className={progress.marketplace === null ? "wait" : "done"}><span>Marktplaats</span><b>{progress.marketplace === null ? "ищу…" : progress.marketplace + " подходящих объявл."}</b></li>
        {labels.map((label) => {
          const source = progress.sources[label];
          return <li key={label} className={!source ? "wait" : source.ok ? "done" : "empty"}><span>{label}</span><b>{!source ? "жду ответа…" : source.ok ? source.parsed + " найдено" : "нет данных"}</b></li>;
        })}
        {progress.pages ? <li className={progress.pages.done >= progress.pages.total ? "done" : "wait"}><span>Страницы магазинов</span><b>{progress.pages.done} из {progress.pages.total}</b></li> : null}
      </ul>
      <p className="research-muted">Точных совпадений с моделью для оценки: <b>{progress.kept}</b>. Обычно 10–40 секунд.</p>
    </div>
  );
}

export function Research({ settings, onOpen }: { settings: SearchSettings; onOpen?: (deal: Deal) => void }) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [useLocation, setUseLocation] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState<Progress>(EMPTY_PROGRESS);
  // Rendered only on the client (the search tab opens after hydration), so storage can be read at once.
  const [history, setHistory] = useState<string[]>(() => typeof window === "undefined" ? [] : loadJson(RESEARCH_HISTORY_KEY, readHistory));
  const requestId = useRef(0);
  const reportRef = useRef<HTMLDivElement | null>(null);
  const location = settings.location?.postcode && settings.radiusKm ? { postcode: settings.location.postcode, radiusKm: settings.radiusKm } : null;

  async function run() {
    const text = query.trim();
    if (text.length < 3) { setError("Укажите модель, например «Sony WH-1000XM5» или «iPhone 15 Pro 256GB»."); return; }
    const initData = window.Telegram?.WebApp?.initData || "";
    const id = ++requestId.current;
    setLoading(true); setError(""); setResult(null); setShowAll(false); setProgress(EMPTY_PROGRESS);
    const nextHistory = rememberQuery(history, text);
    setHistory(nextHistory);
    storeJson(RESEARCH_HISTORY_KEY, nextHistory);
    try {
      const response = await fetch("/api/research", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          initData, query: text, stream: true, includeNew: true, includeUsed: true, includeRefurbished: true,
          minPrice: settings.minPrice, maxPrice: settings.maxPrice,
          postcode: useLocation && location ? location.postcode : null, radiusKm: useLocation && location ? location.radiusKm : null,
        }),
      });
      // Errors before the research starts (auth, limits, bad query) are plain JSON; the research itself is streamed.
      if (!response.ok || !(response.headers.get("Content-Type") || "").includes("ndjson")) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Исследование не удалось.");
      }
      let data: Result | null = null;
      let failure = "";
      await readNdjson(response, (line) => {
        if (id !== requestId.current) return;
        const row = line as { type: string; event?: ResearchProgress; data?: Result; error?: string };
        if (row.type === "progress" && row.event) setProgress((current) => applyProgress(current, row.event!));
        else if (row.type === "result" && row.data) data = row.data;
        else if (row.type === "error") failure = row.error || "Исследование не удалось.";
      });
      if (id !== requestId.current) return;
      if (!data) throw new Error(failure || "Исследование прервалось — попробуйте ещё раз.");
      setResult(data);
      // The form is tall on a phone: bring the Marktplaats results into view.
      window.setTimeout(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (caught) {
      if (id === requestId.current) setError(caught instanceof Error ? caught.message : "Ошибка исследования.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  const canFilter = Boolean(result?.resale);
  const profitable = (result?.listings || []).filter((item) => item.status === "strong" || item.status === "good");
  const shownListings = result ? (canFilter && !showAll ? profitable : result.listings) : [];
  const hiddenCount = result ? result.listings.length - profitable.length : 0;

  return (
    <div className="research-card">
      <div className="research-head"><div><h3>Поиск на Marktplaats</h3><p>Показываем только объявления Marktplaats. Другие сайты нужны лишь для расчёта рыночной цены.</p></div></div>
      <form className="research-form" onSubmit={(event) => { event.preventDefault(); void run(); }}>
        <label className="research-query big-search"><span>Что ищем?</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Модель на любом языке: «айфон 15 про», «Sony A7 IV»…" maxLength={120} autoComplete="off" /></label>
        {history.length ? (
          <div className="memory-row"><span>Недавние</span>
            {history.map((item) => <button type="button" key={item} className="memory-chip" onClick={() => setQuery(item)}>{item}</button>)}
            <button type="button" className="memory-clear" onClick={() => { setHistory([]); storeJson(RESEARCH_HISTORY_KEY, []); }}>очистить</button>
          </div>
        ) : null}
        <div className="chip-row">{SUGGESTIONS.filter((item) => !history.some((past) => past.toLowerCase() === item.toLowerCase())).map((item) => <button type="button" key={item} className="preference-chip" onClick={() => setQuery(item)}>{item}</button>)}</div>
        <p className="settings-note">
          Цена: {settings.minPrice != null || settings.maxPrice != null ? (settings.minPrice != null ? "от " + euro(settings.minPrice) + " " : "") + (settings.maxPrice != null ? "до " + euro(settings.maxPrice) : "") : "без ограничений"}
          {" · "}
          {location ? <label className="inline-check"><input type="checkbox" checked={useLocation} onChange={(event) => setUseLocation(event.target.checked)} /> Marktplaats в радиусе {radiusLabel(location.radiusKm)} от {location.postcode}</label> : "Marktplaats по всей стране (локация не задана в настройках)"}
        </p>
        <button type="submit" className="primary-button research-submit" disabled={loading}>{loading ? "Ищу на Marktplaats…" : "Найти на Marktplaats"}</button>
      </form>
      {error ? <p className="research-error" role="alert">{error}</p> : null}
      {loading ? <ResearchProgressView progress={progress} /> : null}
      {result ? (
        <div className="research-report" ref={reportRef}>
          <p className="research-muted">Модель: <b>{result.identity.searchName}</b>{result.identity.modelCodes.length ? " · артикул " + result.identity.modelCodes.join(", ").toUpperCase() : ""}{result.location ? " · Marktplaats: " + result.location.radiusKm + " км от " + result.location.postcode : ""}</p>
          <div className="why-box">
            <b>Рыночная стоимость: {result.valuation.marketValue != null ? euro(result.valuation.marketValue, true) : "не определена"}</b>
            <p>{result.valuation.reason} · надёжность {CONF[result.valuation.confidence]} · независимых источников {result.valuation.sourceCount} на {result.valuation.domainCount} сайтах · проверено {new Date(result.valuation.checkedAt).toLocaleString("ru-RU")}</p>
            {result.marketplace.count ? <p>На Marktplaats сейчас: медиана {euro(result.marketplace.median, true)} по {result.marketplace.count} объявлениям — только для сравнения, в оценку не входит.</p> : null}
          </div>
          {result.resale ? <p className="research-muted">База перепродажи: {euro(result.resale.basis, true)} ({result.resale.basisLabel}); прибыль ниже — после торга, комиссии 2% и €10 расходов.</p> : null}
          {result.corrections?.length ? <p className="research-muted">Запрос понят как «{result.query}» ({result.corrections.join(", ")})</p> : null}
          <h4>{showAll || !canFilter ? "Объявления на Marktplaats" : "Выгодные объявления на Marktplaats"} · {shownListings.length}</h4>
          {canFilter && !shownListings.length ? <p className="research-muted">Выгодных объявлений сейчас нет.</p> : null}
          {shownListings.length ? <div className="search-results">{shownListings.slice(0, 200).map((item) => {
            const value = result.valuation.marketValue;
            const confidence = result.valuation.confidence === "high" ? "высокая" : result.valuation.confidence === "medium" ? "средняя" : "низкая";
            return (
              <article className="search-result" key={item.url}>
                {item.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  : <span className="image-fallback">▣</span>}
                <div className="search-result-body">
                  <b>{item.title}</b>
                  <small>{[result.identity.searchName, item.itemCondition, item.city, item.distanceKm != null ? Math.round(item.distanceKm) + " км" : "", item.postedAt || ""].filter(Boolean).join(" · ")}</small>
                  <div className="search-result-numbers">
                    <strong>{euro(item.price, true)}</strong>
                    <span>рынок {euro(value, true)}</span>
                    <span className={item.estimatedProfit != null && item.estimatedProfit >= 0 ? "profit-plus" : "profit-minus"}>{item.estimatedProfit == null ? "прибыль —" : (item.estimatedProfit >= 0 ? "+" : "") + euro(item.estimatedProfit) + " · " + pct(item.profitRoi)}</span>
                    {value ? <span>−{Math.max(0, Math.round((1 - item.price / value) * 100))}%</span> : null}
                  </div>
                  {item.maxOffer ? <p className="offer-line">Торг: начни с {euro(item.openingOffer)}, максимум {euro(item.maxOffer)}</p> : null}
                  <div className="search-result-actions">
                    <span className={"confidence-badge c-" + (result.valuation.confidence === "high" || result.valuation.confidence === "medium" ? result.valuation.confidence : "low")}>{confidence}</span>
                    {item.warning ? <span className="status-warn">⚠ {item.warning}</span> : <span className="status-ok">{item.sellerDays != null ? "✓ продавец " + tenureLabel(item.sellerDays) : "Активно"}</span>}
                    <a href={item.url} target="_blank" rel="noopener noreferrer">Marktplaats ↗</a>
                    {onOpen ? <button type="button" className="link-button" onClick={() => onOpen(toDeal(item, result))}>Спросить AI</button> : null}
                  </div>
                </div>
              </article>
            );
          })}</div> : <p className="research-muted">Точных активных объявлений в выбранном диапазоне нет (зарезервированные исключены).</p>}
          {canFilter && hiddenCount ? <button type="button" className="secondary-button full-button" onClick={() => setShowAll(!showAll)}>{showAll ? "Только выгодные" : "Показать все на Marktplaats · ещё " + hiddenCount}</button> : null}
          <details className="source-list">
            <summary>Как посчитана рыночная цена · источников {result.offers.length}</summary>
            <div className="research-summary-grid">
            {SEGMENTS.map(([key, label]) => {
              const stats = result.segments[key];
              return <div key={key}><small>{label}</small><strong>{stats.count ? euro(key === "used" ? stats.median : stats.min, true) : "—"}</strong>
                <span>{stats.count ? (key === "used" ? "медиана, " : "минимум, ") + stats.count + " предл. · " + stats.domains.slice(0, 3).join(", ") : "не найдено"}</span></div>;
            })}
          </div>
            <p className="research-muted">Эти сайты только помогают посчитать цену, товары на них не предлагаются.</p>
          {result.offers.length ? <div className="research-web-links">{result.offers.slice(0, 14).map((item) => (
            <a href={item.url} target="_blank" rel="noopener noreferrer" key={item.url + item.price}><span>{item.title}</span><b>{euro(item.price, true)}</b>
              <small>{item.domain} · {item.segment === "new" ? "новый" : item.segment === "refurbished" ? "восстановленный" : "б/у"}{item.official ? " · официальный" : ""} · проверено {new Date(result.checkedAt).toLocaleDateString("ru-RU")}</small></a>
          ))}</div> : <p className="research-muted">Страницы магазинов с ценой точной модели не найдены.</p>}
          </details>
          {result.variantExamples.length ? (
            <details className="source-list"><summary>Не смешаны с этой моделью · {result.rejected.variants} других версий, {result.rejected.accessories} аксессуаров</summary>
              <ul>{result.variantExamples.map((item) => <li key={item.url}><a href={item.url} target="_blank" rel="noopener noreferrer"><span>{item.title}</span><b>{euro(item.price, true)}</b><small>{item.reason}</small></a></li>)}</ul>
            </details>
          ) : null}
          <p className="advisor-search-meta">Поиск: {result.search.providers.join(", ") || "поисковики недоступны"}{result.search.failedProviders.length ? " (недоступны: " + result.search.failedProviders.join(", ") + ")" : ""} · страниц {result.search.pagesFetched}, с ценами {result.search.pagesWithPrices} · {Math.round(result.durationMs / 1000)} с</p>
          {result.warnings.map((warning) => <p className="research-warning" key={warning}>ⓘ {warning}</p>)}
        </div>
      ) : null}
    </div>
  );
}
