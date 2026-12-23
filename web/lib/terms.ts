import { siteConfig } from "@/site-config";
import { PADDLE_PRICES, PLANS } from "./subscription";

/** Texts the bot must answer with (Telegram rules for selling digital goods: /terms, /paysupport). */
const euro = (cents: number) => "€" + (cents / 100).toLocaleString("nl-NL", { minimumFractionDigits: cents % 100 ? 2 : 0 });

/** Texts the bot must answer with (Telegram rules for selling digital goods: /terms, /paysupport). */
export const TERMS_TEXT = [
  "<b>Условия подписки Deal Radar</b>",
  "",
  "• Доступ к сделкам, поиску, аналитике, AI-советнику и уведомлениям открывается после оплаты. Бесплатного пробного периода нет; первый месяц — за полцены.",
  `• На сайте и в приложениях (оплата через Paddle): месяц — ${euro(PADDLE_PRICES.month)}, первый месяц — ${euro(PADDLE_PRICES.month * (100 - PADDLE_PRICES.firstMonthDiscountPercent) / 100)}, продлевается автоматически; год — ${euro(PADDLE_PRICES.year)}. Отмена в любой момент в личном кабинете Paddle, доступ сохраняется до конца оплаченного периода. Продавец и плательщик НДС — Paddle.`,
  `• В Telegram (Stars): первый месяц — ${PLANS.intro.stars} ⭐ за 30 дней; месяц — ${PLANS.month.stars} ⭐ с автопродлением каждые 30 дней (отмена в профиле Deal Radar или в настройках Telegram); год — ${PLANS.year.stars} ⭐ одним платежом за 365 дней.`,
  "• Скидка на первый месяц действует один раз для нового покупателя.",
  "• Deal Radar показывает объявления Marktplaats и оценку их рыночной стоимости. Это информация, а не гарантия прибыли: проверяйте товар и продавца перед покупкой.",
  "• Услуга начинается сразу после оплаты; оплачивая, вы соглашаетесь с этим. Если сервис не работал по нашей вине или оплата прошла по ошибке, напишите /paysupport — разберём и при необходимости вернём деньги.",
].join("\n");

export const PAYSUPPORT_TEXT = [
  "<b>Поддержка по оплате</b>",
  "",
  "Опишите проблему ответным сообщением или напишите напрямую:",
  siteConfig.contactEmail ? "• E-mail: " + siteConfig.contactEmail : "",
  siteConfig.telegramLabel ? "• Telegram: " + siteConfig.telegramLabel : "",
  "",
  "Укажите дату оплаты и тариф. Отвечаем в течение 2 рабочих дней.",
].filter((line, index, all) => line || all[index - 1]).join("\n");
