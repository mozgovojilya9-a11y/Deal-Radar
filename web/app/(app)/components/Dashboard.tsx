"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import type { Deal, FastMover, RunRecord, ScannerStats } from "@/lib/deals";
import { DealCard } from "./DealCard";
import { FastMovers } from "./FastMovers";
import { needsAuthCheck } from "@/lib/authenticity";
import { CHEAP_LIMIT, type CatalogFilters } from "./tabs/CatalogTab";
import { RadarScope } from "./RadarScope";
import { LineChart } from "./charts";
import { ageLabel, euro, plural } from "./ui";

const fmt = (value: number | null | undefined) => value == null ? "—" : value.toLocaleString("ru-RU");

export function Dashboard({ deals, stats, scannedAt, lastLoaded, loading, saved, onSave, onOpen, onShow }: {
  deals: Deal[];
  stats: ScannerStats | null;
  scannedAt: string | null;
  /** When the catalogue was last loaded: the reference time for "how old is the scan". */
  lastLoaded: number | null;
  loading: boolean;
  saved: string[];
  onSave: (id: string) => void;
  onOpen: (deal: Deal) => void;
  /** Opens the catalogue with exactly these filters. */
  onShow: (filters: Partial<CatalogFilters>) => void;
}) {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [movers, setMovers] = useState<FastMover[]>([]);
  useEffect(() => {
    apiFetch("/api/analytics?range=week").then((r) => r.ok ? r.json() : null)
      .then((data) => { if (data?.runs) setRuns(data.runs); if (data?.fastMovers) setMovers(data.fastMovers); }).catch(() => undefined);
  }, []);
  const profitable = deals.filter((deal) => deal.status === "strong" || deal.status === "good");
  const best = profitable.filter((deal) => deal.status === "strong");
  const held = deals.filter(needsAuthCheck).length;
  const waiting = deals.length - profitable.length - held;
  const drops = profitable.filter((deal) => deal.price_dropped_at);
  const profit = profitable.reduce((sum, deal) => sum + (Number(deal.estimated_profit) || 0), 0);
  const ranked = [...profitable].sort((a, b) => (b.deal_score ?? 0) - (a.deal_score ?? 0) || (b.estimated_profit ?? 0) - (a.estimated_profit ?? 0));
  // One seller with the same model posted twice takes one place on the shelf.
  const shelf = ranked.filter((deal, index) => !deal.seller || ranked.findIndex((other) => other.seller?.id === deal.seller!.id && other.model_group === deal.model_group && other.price === deal.price) === index);
  const [leader, ...others] = shelf;
  const top = others.slice(0, 6);
  // Good finds that need little money, when the main shelf does not show them already.
  const cheap = others.slice(6).filter((deal) => deal.price <= CHEAP_LIMIT).slice(0, 3);
  const ageHours = scannedAt && lastLoaded ? (lastLoaded - Date.parse(scannedAt)) / 3_600_000 : null;
  const healthy = ageHours !== null && ageHours <= 3;
  const card = (deal: Deal, featured = false) => <DealCard key={deal.listing_id} deal={deal} featured={featured} saved={saved.includes(deal.listing_id)} onSave={() => onSave(deal.listing_id)} onOpen={() => onOpen(deal)} />;

  return (
    <section className="content-section dashboard">
      <div className="dash-top">
        <div className="money-card">
          <span className={"radar-status " + (healthy ? "ok" : "stale")}><i />{healthy ? "Радар активен" : scannedAt ? "Данные устарели" : "Ожидаем данные"}{scannedAt ? " · " + ageLabel(scannedAt) : ""}</span>
          <div className="money-sum">
            <h1>Можно заработать</h1>
            <strong>{loading && !deals.length ? "…" : euro(profit)}</strong>
            <p>{profitable.length} {plural(profitable.length, "сделка", "сделки", "сделок")} после торга, комиссий и расходов</p>
          </div>
          <div className="dash-kpis">
            <button type="button" className="kpi best" onClick={() => onShow({ tier: "strong" })}><strong>{fmt(best.length)}</strong><span>отличных</span></button>
            <button type="button" className="kpi good" onClick={() => onShow({ tier: "good" })}><strong>{fmt(profitable.length - best.length)}</strong><span>хороших</span></button>
            <button type="button" className="kpi drop" onClick={() => onShow({ dropsOnly: true })} disabled={!drops.length}><strong>{fmt(drops.length)}</strong><span>снижены</span></button>
            <button type="button" className="kpi watch" onClick={() => onShow({ tier: "candidate" })}><strong>{fmt(waiting)}</strong><span>ждут цены</span></button>
          </div>
        </div>
        {leader ? <div className="leader"><h2 className="leader-label">Сделка номер один</h2>{card(leader, true)}</div> : null}
      </div>

      {held ? <button type="button" className="auth-note" onClick={() => onShow({ tier: "verify" })}>⚠ {fmt(held)} {plural(held, "находка ждёт", "находки ждут", "находок ждут")} проверки подлинности →</button> : null}

      {top.length ? (
        <div>
          <div className="block-head"><h3>Лучшие сейчас</h3><button type="button" className="link-button" onClick={() => onShow({})}>Весь каталог →</button></div>
          <div className="deal-grid">{top.map((deal) => card(deal))}</div>
        </div>
      ) : !leader ? (
        loading ? <div className="deal-grid">{Array.from({ length: 3 }).map((_, index) => <div className="skeleton-card" key={index}><div /><span /><span /></div>)}</div>
          : <p className="chart-empty">Сейчас нет предложений с подтверждённой прибылью. Радар показывает только то, что выгодно по независимым ценам.</p>
      ) : null}

      {cheap.length ? (
        <div>
          <div className="block-head"><h3>Недорогие находки</h3><button type="button" className="link-button" onClick={() => onShow({ cheapOnly: true })}>Все до €{CHEAP_LIMIT} →</button></div>
          <div className="deal-grid">{cheap.map((deal) => card(deal))}</div>
        </div>
      ) : null}

      <div className="dash-bottom">
        <div className="analytics-card-block">
          <div className="block-head"><h3>Радар</h3><small>ближе к центру — выше балл</small></div>
          <RadarScope deals={profitable} waiting={waiting} onOpen={onOpen} />
        </div>
        <div className="dash-side">
          {movers.length ? (
            <div className="analytics-card-block">
              <div className="block-head"><h3>Быстро находят покупателя</h3><small>доля уже зарезервированных</small></div>
              <FastMovers rows={movers} limit={6} onCategory={(category) => onShow({ category })} />
            </div>
          ) : null}
          <div className="analytics-card-block">
            <div className="block-head"><h3>Активность радара</h3><small>{stats?.unique ? "последний запуск: " + fmt(stats.unique) + " объявлений" : "объявлений за запуск"}</small></div>
            <LineChart label="уникальных объявлений за запуск" points={runs.map((run) => ({ x: new Date(run.startedAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), y: run.unique || 0 }))} />
          </div>
        </div>
      </div>
    </section>
  );
}
