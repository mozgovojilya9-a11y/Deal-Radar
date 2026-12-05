# 6. Настройка и запуск

## Локально

```bash
python -m unittest discover -s tests     # тесты сканера
python bot.py --dry                       # прогон без публикации
cd web && npm install
npm run lint && npm run typecheck && npm test && npm run build
npm run dev
```
Требования: Python 3.9+, Node.js 24+.

## Vercel (Root Directory = `web`, ветка `main`)

| Переменная | Обязательна | Назначение |
|---|---|---|
| `TELEGRAM_TOKEN` | да | Проверка `initData`, платежи, бот |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | нет | ИИ-советник |
| `TAVILY_API_KEY` | нет | Веб-поиск с серверного IP |
| `BRAVE_SEARCH_API_KEY`, `GOOGLE_CSE_KEY`, `GOOGLE_CSE_CX` | нет | Доп. поисковики |
| `DEALS_FEED_URL` | нет | Свой URL фида |
| `CRON_SECRET` (≥16 симв.), `GITHUB_DISPATCH_TOKEN` | нет | Запуск сканера через `/api/cron/scan`, настройка webhook |
| `FEED_KEY` | для подписки | Расшифровка фида (то же значение, что в GitHub) |
| `UPSTASH_REDIS_REST_URL/TOKEN` | для подписки | Пробный период |
| `PAYWALL_ENABLED=1` | для подписки | Включает платный доступ |
| `NEXT_PUBLIC_SITE_URL` | нет | Канонический домен сайта |
| `CONTACT_TELEGRAM_CHAT_ID`, `RESEND_API_KEY`, `CONTACT_FROM_EMAIL`, `CONTACT_TO_EMAIL` | нет | Доставка контактной формы |

Проверить, что задано в проде: `GET /api/diagnostics`.

## GitHub (Settings → Secrets and variables → Actions)

| Имя | Тип | Назначение |
|---|---|---|
| `GEMINI_API_KEY` | secret | ИИ-проверка в сканере |
| `TELEGRAM_TOKEN`, `TELEGRAM_CHAT_ID` | secret | Алерты о сделках |
| `FEED_KEY` | secret | Шифрование фида |
| `PAYWALL_ENABLED` | variable | Алерты всем подписчикам |

## Telegram
BotFather `/setmenubutton` → Production URL Vercel. Для платежей — один раз открыть
`https://<app>/api/telegram/setup?key=<CRON_SECRET>`.

## Где что менять
- Категории, пороги, радиус: [config.json](../../config.json)
- Цены новых товаров: [retail_prices.json](../../retail_prices.json)
- Контакты и бренд сайта: [web/site-config.ts](../../web/site-config.ts)
- Тексты сайта: [web/lib/site/dictionaries/](../../web/lib/site/dictionaries/)
- Визуальная тема: [web/app/(app)/globals.css](../../web/app/(app)/globals.css) (приложение), [web/app/(site)/site.css](../../web/app/(site)/site.css) (сайт)
- Формула deal score: `deal_score` в `bot.py` и [web/lib/score.ts](../../web/lib/score.ts) (сверяются с [score_fixtures.json](../../score_fixtures.json))
