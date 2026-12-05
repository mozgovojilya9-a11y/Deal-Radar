/**
 * Authenticity of a would-be deal, decided by the scanner (bot.py `assess_authenticity`): a price far below
 * the market, seller signals and an AI photo review. A listing that did not pass is shown in its own
 * "check authenticity" section with its possible profit, never as a deal and never in alerts.
 */
import type { Deal } from "./deals";

export type AuthenticityAi = {
  risk: number;
  verdict: "likely_genuine" | "uncertain" | "likely_fake";
  stock_photos: boolean;
  signals: string[];
  ask_seller: string[];
  photos: number;
};

export type Authenticity = {
  verdict: "ok" | "check";
  risk_level: "high" | "medium" | "low";
  /** 0–100: how many warning signs were found. */
  score: number;
  /** Asking price as a share of the market value. */
  price_ratio: number | null;
  reasons: string[];
  seller: { id?: string; active_years: number | null; active_since: string | null; seller_type: string | null } | null;
  ai: AuthenticityAi | null;
  checked_at?: string;
};

export function needsAuthCheck(deal: Pick<Deal, "status" | "authenticity">): boolean {
  return deal.status === "candidate" && deal.authenticity?.verdict === "check";
}

const HIGH_RISK_TITLE = /\b(air\s?pods|apple\s+watch|dyson)\b/i;

const CHECKLISTS: Array<[RegExp, string[]]> = [
  [/\bair\s?pods\b/i, [
    "Серийный номер на внутренней стороне крышки кейса совпадает с номером в «Настройки → Bluetooth → (i)» и на коробке",
    "Проверь серийный номер на checkcoverage.apple.com — подделки дают «неверный номер» или чужую модель",
    "При подключении к iPhone появляется анимация с правильным названием модели и уровнем заряда кейса и наушников",
    "Шрифт на кейсе ровный и мелкий, шарнир крышки без люфта, магнит закрывает крышку уверенно",
  ]],
  [/\bapple\s+watch\b|^apple-watch$/i, [
    "Серийный номер в «Настройки → Основные → Об этом устройстве» совпадает с гравировкой на корпусе и коробкой",
    "Часы привязываются к iPhone через приложение Watch — подделка не открывает приложение Apple Watch",
    "Блокировка активации снята: продавец при тебе выходит из Apple ID (иначе часы нельзя использовать)",
    "Проверь серийный номер на checkcoverage.apple.com",
  ]],
  [/\bdyson\b|^dyson$/i, [
    "Серийный номер на ручке или под фильтром (формат вроде «XXX-EU-XXX0000A») — проверь его через поддержку Dyson",
    "Логотип чёткий, пластик без заусенцев и следов клея; насадки встают на место магнитом без люфта",
    "Кабель и вилка с европейской маркировкой, на корпусе — текст про модель и напряжение",
    "Чек из магазина (Coolblue, MediaMarkt, dyson.nl), а не «из-за границы» или «подарок»",
  ]],
  [/^watch-|horloge|tissot|diesel|hugo boss|tommy/i, [
    "Номер модели на задней крышке совпадает с номером в объявлении и в каталоге бренда",
    "Ровный шрифт на циферблате и гравировка на заводной головке; у Tissot T-Touch — работает сенсорное стекло",
    "Гарантийная карта с печатью магазина и номером часов",
  ]],
  [/ray-?ban|meta wayfarer|^rayban$/i, [
    "Очки подключаются в приложении Meta AI и показывают серийный номер",
    "Внутри дужки — маркировка модели RW4012 и логотип Ray-Ban, на линзе — гравировка «RB»",
  ]],
  [/michael kors|north face|^bag-|^backpack-/i, [
    "Ровные швы, металлическая фурнитура с гравировкой бренда, логотип не отклеивается",
    "Внутренний ярлык с кодом модели и страной производства",
    "Сравни фото с официальным сайтом бренда: форма, цвет подкладки, расположение логотипа",
  ]],
  [/\bjbl\b|^speaker-jbl$|^headphones-sony$|\bsony\b.*\b(wh|wf)-/i, [
    "Устройство обновляется через официальное приложение (JBL Portable / Sony Headphones Connect)",
    "Серийный номер на корпусе совпадает с номером на коробке",
  ]],
];

const GENERIC_CHECKLIST = [
  "Встреться лично и проверь товар до оплаты; не плати заранее и не переходи в WhatsApp по ссылке продавца",
  "Попроси показать чек или фото серийного номера рядом с запиской с твоим именем",
];

/** What to check at the meeting; empty for categories where fakes are rare. */
export function authChecklist(deal: Pick<Deal, "category_key" | "title" | "authenticity">): string[] {
  const subject = deal.category_key + " " + deal.title;
  const own = CHECKLISTS.find(([pattern]) => pattern.test(deal.title) || pattern.test(deal.category_key))?.[1];
  const risky = Boolean(own) || HIGH_RISK_TITLE.test(subject) || (deal.authenticity && deal.authenticity.risk_level !== "low") || deal.authenticity?.verdict === "check";
  if (!risky) return [];
  return [...(own || []), ...GENERIC_CHECKLIST];
}

export const AI_VERDICT_LABEL: Record<AuthenticityAi["verdict"], string> = {
  likely_genuine: "похоже на оригинал",
  uncertain: "по фото не понять",
  likely_fake: "похоже на подделку",
};
