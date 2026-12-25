"use client";

import type { Deal, MarketBasis } from "@/lib/deals";
import { euro } from "./ui";

export const CONDITION_RU: Record<NonNullable<MarketBasis["condition"]>, string> = {
  new: "новый", like_new: "как новый", used: "б/у", refurbished: "восстановленный",
};

const METHOD_NOTE: Record<MarketBasis["method"], string> = {
  "nl+eu": "",
  nl: "Цены в Европе для этой модели пока не найдены — оценка по Marktplaats.",
  eu: "Похожих объявлений на Marktplaats пока мало — оценка по б/у ценам в Европе.",
  new: "Б/у цен пока мало — оценка от цены нового с учётом обычной потери стоимости.",
};

/** "Дешевле 92% таких же объявлений": where the asking price stands among the same model in the same condition. */
export function cheaperThanLabel(basis: MarketBasis | null | undefined): string | null {
  const nl = basis?.nl;
  if (!nl || nl.count < 5 || nl.cheaper_than < 0.6) return null;
  const share = Math.round(nl.cheaper_than * 100);
  const same = nl.basis === "same" && basis?.condition ? " в состоянии «" + CONDITION_RU[basis.condition] + "»" : "";
  return share >= 100 ? "Дешевле всех " + nl.count + " похожих объявлений" + same : "Дешевле " + share + "% похожих объявлений" + same;
}

/** The anchors of the market value: the new price, Marktplaats in the same condition, used prices abroad. */
export function MarketBasisBox({ deal }: { deal: Deal }) {
  const basis = deal.market_basis;
  if (!basis) return null;
  const condition = basis.condition ? CONDITION_RU[basis.condition] : null;
  const value = deal.market_value ?? deal.expected_resale_price ?? null;
  const combine = basis.method === "nl+eu"
    ? (basis.agree ? "Marktplaats и Европа сходятся — взято взвешенное среднее." : "Marktplaats и Европа расходятся больше чем на 30% — взята меньшая цена, чтобы не переоценить.")
    : METHOD_NOTE[basis.method];
  const cheaper = cheaperThanLabel(basis);
  return (
    <section className="basis-box" aria-label="Как посчитана цена">
      <b>Как посчитана рыночная цена{condition ? " для состояния «" + condition + "»" : ""}</b>
      <dl className="basis-rows">
        <div className={basis.new ? "" : "missing"}>
          <dt>Новый в магазинах</dt>
          <dd>{basis.new ? <>{euro(basis.new.price, true)}<small>{basis.new.sources ? basis.new.sources + " магаз." : "справочник"}</small></> : <small>не найден</small>}</dd>
        </div>
        <div className={basis.nl ? "" : "missing"}>
          <dt>Marktplaats{basis.nl?.basis === "same" && condition ? ", «" + condition + "»" : ""}</dt>
          <dd>{basis.nl ? <>{euro(basis.nl.value, true)}<small>{basis.nl.count} объявл.{basis.nl.basis === "all" && condition ? ", пересчёт на «" + condition + "»" : basis.nl.basis === "family" ? " близких версий, взята нижняя цена" : ""}</small></> : <small>мало объявлений</small>}</dd>
        </div>
        {basis.sold ? (
          <div>
            <dt>Уже зарезервированы</dt>
            <dd>{euro(basis.sold.value, true)}<small>{basis.sold.count} объявл. — близко к цене продажи</small></dd>
          </div>
        ) : null}
        <div className={basis.eu ? "" : "missing"}>
          <dt>Б/у в Европе</dt>
          <dd>{basis.eu ? <>{euro(basis.eu.value, true)}<small>{basis.eu.count} предл. · {basis.eu.domains} сайт.</small></> : <small>не найдено</small>}</dd>
        </div>
        <div className="basis-total">
          <dt>Рыночная цена</dt>
          <dd>{euro(value, true)}{basis.capped ? <small>не выше цены нового</small> : null}</dd>
        </div>
      </dl>
      {combine ? <p className="detail-muted">{combine}</p> : null}
      {cheaper ? <p className="basis-cheaper">{cheaper}</p> : null}
      {basis.nl?.examples?.length ? (
        <details className="source-list">
          <summary>Похожие объявления на Marktplaats · {basis.nl.examples.length}</summary>
          <ul>{basis.nl.examples.map((example) => (
            <li key={example.url}><a href={example.url} target="_blank" rel="noopener noreferrer">
              <span>{example.title || "Объявление"}</span>
              <b>{euro(example.price, true)}</b>
              <small>{[example.condition, example.city].filter(Boolean).join(" · ")}</small>
            </a></li>
          ))}</ul>
        </details>
      ) : null}
    </section>
  );
}
