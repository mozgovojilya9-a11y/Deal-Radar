# 5. ИИ-агенты и внешние сервисы

Правило проекта: **ИИ никогда не придумывает цены и суммы.** Медианы, прибыль, ROI и комиссии считает код;
модель только проверяет совпадение товара, предлагает поисковые варианты и формулирует текст.
В ответе советника удаляется любое предложение с суммой, которой нет в данных.

## ИИ-компоненты

| Агент | Модель | Где | Что делает |
|---|---|---|---|
| Проверка объявлений | Gemini `gemini-3.5-flash-lite` (бесплатный тариф) | `bot.py` → `request_ai_listing_review` | Решает, тот ли это товар (не аксессуар/другая модель). До 4 новых объявлений на категорию за прогон, кэш по тексту. В последнем прогоне: 1 378 проверено, 396 отклонено |
| План поиска | Gemini | `bot.py` → `request_ai_search_plan` | Предлагает дополнительные поисковые фразы для категорий с `ai_discovery` (PS5, Ray-Ban, iPhone 16) |
| ИИ-советник по товару | Gemini | [web/lib/advisor.ts](../../web/lib/advisor.ts), `/api/advisor` | Веб-исследование цен + короткий ответ и риски в отдельном временном чате на каждый товар |
| Проверка подлинности по фото | Gemini (изображения + текст) | `bot.py` → `request_ai_authenticity_review` | Для будущих Best/Good в категориях с частыми подделками (Dyson, AirPods, Apple Watch) и для всего, что дешевле 60 % рынка: смотрит до 3 фото, оценивает риск подделки 0–1, пишет признаки и вопросы продавцу. До 6 проверок за прогон, кэш по объявлению и цене на 7 дней |
| Google Search через Gemini | Gemini grounding | [web/lib/grounded-search.ts](../../web/lib/grounded-search.ts) | Цены из Google только с привязкой к конкретному источнику; в сканере выключено (`grounding: false`), квота бережётся для советника |
| Локальный запасной вариант | Ollama `qwen2.5:3b` | [scripts/run_local_radar.sh](../../scripts/run_local_radar.sh) | Запуск сканера на Mac каждые 15 мин, если квота Gemini исчерпана |
| Понимание запросов | без ИИ (правила) | [web/lib/query-understanding.ts](../../web/lib/query-understanding.ts) | Русские названия → модели, исправление опечаток |
| Идентификация товара | без ИИ (правила) | [web/lib/product-identity.ts](../../web/lib/product-identity.ts) | exact / variant / similar / accessory / mismatch |

Без ключа Gemini сканер переходит на детерминированное сопоставление.

## Автоматизация

| Агент | Расписание | Что делает |
|---|---|---|
| GitHub Actions `deals` | каждые 10 мин + при пуше в `bot.py`/`config.json` | Тесты → сканер → публикация фида |
| GitHub Actions `Mini App build` | при пуше/PR | typecheck, тесты Python и Node, сборка Next.js |
| cron-job.org (опционально) | каждые 10 мин | Вызывает `/api/cron/scan`, который запускает workflow через GitHub API (GitHub может задерживать встроенное расписание) |
| Telegram-бот | по событиям | Открывает Mini App, принимает платежи, шлёт алерты и сообщения из форм |

## Внешние сервисы (бюджет €0)

| Сервис | Использование | Ключ / переменная |
|---|---|---|
| GitHub Actions | Сканер, хранение фида | — |
| Vercel Hobby | Mini App, сайт, API | — |
| Google Gemini API | ИИ-проверка, советник | `GEMINI_API_KEY` |
| Tavily | Веб-поиск для советника (1000/мес) | `TAVILY_API_KEY` |
| Brave Search API, Google CSE | Доп. поиск (опционально) | `BRAVE_SEARCH_API_KEY`, `GOOGLE_CSE_KEY`, `GOOGLE_CSE_CX` |
| Telegram Bot API | Авторизация, Stars, алерты | `TELEGRAM_TOKEN`, `TELEGRAM_CHAT_ID` |
| Upstash Redis | Даты пробного периода | `UPSTASH_REDIS_REST_URL/TOKEN` |
| Resend | Email из контактной формы | `RESEND_API_KEY`, `CONTACT_FROM_EMAIL` |
| PDOK | Геокодинг | — |

## Состояние поисковиков (последний прогон)
Bing даёт нерелевантные результаты; DuckDuckGo и DDG Lite — HTTP 202 (антибот); Yahoo — HTTP 500;
Brave — HTTP 429. Новых оценок за прогон: 6 исследовано, 2 оценено, 519 взято из кэша.
Это главное узкое место покрытия оценками (см. [07](07-next-steps.md)).
