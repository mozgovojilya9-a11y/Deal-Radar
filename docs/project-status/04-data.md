# 4. Данные

## Принцип оценки (с 10.12.2026)
Рыночная цена считается **для состояния конкретного объявления** («Nieuw», «Zo goed als nieuw», «Gebruikt», «Refurbished») по трём якорям ([bot.py](../../bot.py) → `market_estimate`):
1. **Новый в магазинах** — нижний квартиль цен магазинов (BCC → bol/MediaMarkt/Amazon/Coolblue, Coolblue, Alternate, Tavily) или официальный магазин; считается, если подтверждён ≥2 магазинами.
2. **Marktplaats в том же состоянии** — объявления той же модели (та же группа модели, не зарезервировано, последние 21 день) из базы сканера; фиксированные цены и «bieden vanaf» (минимум продавца — осторожная нижняя граница), без комплектов («+ 2 controllers», «met 5 games»); медиана без выбросов. Если таких меньше 5 — медиана всех состояний × коэффициент состояния (коэффициенты сканер считает по данным каждого прогона; по умолчанию новый 1.12, как новый 1.03, б/у 0.90, восстановленный 0.98).
3. **Б/у в Европе** — Kleinanzeigen, Willhaben, Subito, Refurbed и др. (смесь состояний, тот же коэффициент).

Сведение: если Marktplaats и Европа отличаются не больше чем на 30 % — взвешенное среднее (высокая уверенность при ≥6 объявлениях); если сильнее — **берётся меньшая**. Б/у цена не может быть выше цены нового × (0.92 новый / 0.85 как новый / 0.78 б/у). Без б/у данных — цена нового × 0.62 с поправкой на состояние (только Good, повышенные пороги прибыли). Для запросов без групп моделей объявления Marktplaats не сравниваются (могут быть другие модели). В карточке: блок «Как посчитана рыночная цена» и 5 похожих объявлений, «Дешевле N% похожих объявлений».

## Категории сканера (33)

| Группа | Категории (мин. цена € / мин. прибыль €) |
|---|---|
| Смартфоны | iPhone 12–16 (150–350 / 55), Samsung Galaxy S (150 / 50) |
| Apple | MacBook Air/Pro (300 / 80), iPad (120 / 45), Apple Watch (80 / 40), AirPods Max 2 (150) |
| Консоли | PlayStation 5 (150 / 50), Nintendo Switch 2 (120 / 45), Steam Deck (180 / 50) |
| Фото/видео | Sony Alpha (180 / 100), Canon EOS (150 / 100), объективы Sony FE (120 / 60), GoPro (70 / 45), дроны DJI (100 / 90), микрофоны DJI (35 / 35) |
| Аудио | Наушники Sony (35 / 35), колонки JBL (40 / 25) |
| Хранение | SSD Samsung T7–T9, SanDisk Extreme (30 / 25) |
| Дом | Dyson (100 / 50) |
| Новые с 05.12.2026 | Meta Quest 3 / 3S (120 / 40), DJI Osmo Pocket / Action (100 / 40), часы Garmin (60 / 40) |
| Удалены 05.12.2026 | Телевизоры — хороших сделок не находили |
| Часы | Diesel, Hugo Boss, Tommy Hilfiger, Tissot (40–80) |
| Сумки | Michael Kors сумки и рюкзаки, The North Face рюкзаки |
| Очки | Ray-Ban Meta Wayfarer Gen 2+ |

Больше всего объявлений в каталоге сейчас: Michael Kors (84), JBL (58), MacBook (57), iPad (34), iPhone 16 (31), ТВ (31).

## Экономика (config.json → `profitability`)
Резерв 5 % от рынка, торг покупателя 4 %, комиссия продажи 2 % (с 05.12.2026; частные продажи на Marktplaats бесплатны), фикс. расходы €10.
Глобально: прибыль ≥ €40 и ROI ≥ 20 %; для Best ROI ≥ 30 %. Каждая категория может поднять пороги.

## Источники данных

| Источник | Для чего |
|---|---|
| Marktplaats search API (публичный) | Объявления-кандидаты, фото, описание, координаты |
| Страница объявления Marktplaats | Проверка «зарезервировано» / продано (404/410) |
| Coolblue, Alternate (напрямую) | Цены новых товаров |
| BCC.nl (сравнение цен) | Цены новых в bol.com, MediaMarkt, Amazon.nl, Coolblue, Belsimpel, Kaufland — эти магазины блокируют серверы GitHub напрямую, а BCC нет (с 05.12.2026) |
| Google Search через Gemini | Цены bol/MediaMarkt/Amazon/официальных магазинов; в сканере с лимитом 2 запроса за прогон и 150 в сутки (`grounding_per_run`, `grounding_per_day`) |
| Refurbed.nl, MediaMarkt refurbished | Цены восстановленных |
| Kleinanzeigen.de, Vinted | Цены б/у |
| Brave, Bing, DuckDuckGo, Yahoo (HTML/RSS) | Поиск страниц с ценами |
| Tavily, Google через Gemini (опционально) | Поиск с серверных IP |
| PDOK Locatieserver | Геокодинг индексов и городов |
| retail_prices.json | 6 ручных цен новых камер (Sony A7 IV, Fujifilm X-T5, Nikon Z6III/Z50II/Zf/Z8) |

Напрямую с серверов GitHub не отвечают (проверено 05.12.2026, обход защиты не делается): bol.com, MediaMarkt, beslist.nl, kieskeurig.nl, Tweakers, eBay, Back Market; Amazon.nl — 1 ответ из 3. Их цены приходят через BCC.nl и Google Search (Gemini).

**Цена нового** = нижний квартиль цен новых в магазинах (или цена официального магазина). Б/у оценка не может быть выше 90 % цены нового, если цена нового подтверждена официальным магазином или ≥2 предложениями.

## Хранилища

| Где | Что |
|---|---|
| `state.db` (SQLite, кэш GitHub Actions) | Таблицы: `listings`, `listing_prices`, `evaluations`, `status_history`, `external_valuations`, `external_offers`, `ai_reviews`, `ai_search_plans`, `ai_market_references`, `geocache`, `scan_runs`, `authenticity_checks`, `sent`, `notified`, `meta`. Миграции только добавляющие. Сброс кэша GA = потеря истории цен |
| Ветка `deals-data` → `data/deals.json` (~3,5 МБ) | Фид: `deals`, `funnel`, `runHistory` (400 прогонов), `runDaily`, `priceChanges`, `rejected`, `scannerStats` |
| `localStorage` в браузере | Избранное, покупки, настройки, сохранённые поиски |
| Upstash Redis (если подключён) | Дата начала пробного периода |
| Telegram | Платежи Stars (база платежей не нужна) |

Сейчас фид **не зашифрован** и читается публично из GitHub (`FEED_KEY` не задан).

## Поля сделки в фиде (основные)
`listing_id`, `title`, `price`, `previous_price`, `price_history`, `market_value`, `market_confidence`,
`market_samples`, `market_sources`, `used_price` / `new_price` / `refurbished_price`, `estimated_profit`, `profit_roi`,
`deal_score`, `score_parts`, `status`, `status_history`, `warning_flags`, `ai_review`, `city`, координаты,
`distance_km`, `opening_offer_price`, `max_offer_price`, `reserved`, `active`.
