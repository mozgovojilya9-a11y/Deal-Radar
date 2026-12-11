import { CATEGORIES } from "@/lib/categories";
import type { Locale } from "./i18n";

/** Site group keys, in the same order as CATEGORY_GROUPS in lib/categories.ts. */
export const GROUP_KEYS = [
  "phones", "computers", "consoles", "audio", "cameras", "home", "smartwatches", "watches", "bags", "eyewear", "lego",
] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

const GROUP_BY_RU: Record<string, GroupKey> = {
  "Телефоны и планшеты": "phones",
  "Компьютеры": "computers",
  "Игровые консоли": "consoles",
  "Наушники и аудио": "audio",
  "Камеры и объективы": "cameras",
  "Техника для дома": "home",
  "Умные часы": "smartwatches",
  "Обычные часы": "watches",
  "Сумки и рюкзаки": "bags",
  "Очки": "eyewear",
  "LEGO": "lego",
};

/** The app's category labels are partly Russian; the website needs Dutch and English ones. */
const LABEL_PATTERNS: Array<[RegExp, Record<Locale, (brand: string) => string>]> = [
  [/^Наушники (.+)$/, { nl: (b) => `${b}-koptelefoons`, en: (b) => `${b} headphones` }],
  [/^Колонки (.+)$/, { nl: (b) => `${b}-speakers`, en: (b) => `${b} speakers` }],
  [/^Микрофоны (.+)$/, { nl: (b) => `${b}-microfoons`, en: (b) => `${b} microphones` }],
  [/^Камеры (.+)$/, { nl: (b) => `${b}-camera's`, en: (b) => `${b} cameras` }],
  [/^Объективы (.+)$/, { nl: (b) => `${b}-objectieven`, en: (b) => `${b} lenses` }],
  [/^Сумки (.+)$/, { nl: (b) => `${b}-tassen`, en: (b) => `${b} bags` }],
  [/^Рюкзаки (.+)$/, { nl: (b) => `${b}-rugzakken`, en: (b) => `${b} backpacks` }],
];
const FIXED_LABELS: Record<string, Record<Locale, string>> = {
  "Дроны DJI": { nl: "DJI-drones", en: "DJI drones" },
  "Телефоны других моделей": { nl: "Overige telefoons", en: "Other phones" },
  "Планшеты и e-readers": { nl: "Tablets & e-readers", en: "Tablets & e-readers" },
  "Ноутбуки, компьютеры и мониторы": { nl: "Laptops, computers & monitoren", en: "Laptops, computers & monitors" },
  "Видеокарты и процессоры": { nl: "Videokaarten & processors", en: "Graphics cards & CPUs" },
  "Другие консоли и VR": { nl: "Overige consoles & VR", en: "Other consoles & VR" },
  "Наушники, колонки и проекторы": { nl: "Koptelefoons, speakers & beamers", en: "Headphones, speakers & projectors" },
  "Фото, видео и дроны": { nl: "Foto, video & drones", en: "Photo, video & drones" },
  "Кофемашины и техника для дома": { nl: "Koffiemachines & huishoudtechniek", en: "Coffee machines & home tech" },
};

export function siteCategoryLabel(key: string, locale: Locale): string {
  const label = CATEGORIES.find((item) => item.key === key)?.label;
  if (!label) return key;
  if (FIXED_LABELS[label]) return FIXED_LABELS[label][locale];
  for (const [pattern, make] of LABEL_PATTERNS) {
    const match = label.match(pattern);
    if (match) return make[locale](match[1]);
  }
  return label;
}

export function siteGroupOf(key: string): GroupKey | null {
  const group = CATEGORIES.find((item) => item.key === key)?.group;
  return group ? GROUP_BY_RU[group] ?? null : null;
}

export type CategoryGroup = { key: GroupKey; items: Array<{ key: string; label: string }> };

/** Every category the scanner is configured for, grouped for the website. */
export function categoryGroups(locale: Locale): CategoryGroup[] {
  return GROUP_KEYS.map((group) => ({
    key: group,
    items: CATEGORIES.filter((item) => GROUP_BY_RU[item.group] === group)
      .map((item) => ({ key: item.key, label: siteCategoryLabel(item.key, locale) })),
  })).filter((group) => group.items.length > 0);
}

/** Category keys that belong to each "in focus" block on the categories page. */
export const FOCUS_KEYS: Record<string, string[]> = {
  airpods: ["airpods-max"],
  rayban: ["rayban"],
  playstation: ["ps5"],
  cameras: ["camera-sony", "camera-canon", "lens-sony-fe", "action-camera-gopro", "camera-dji-osmo"],
  drones: ["drones"],
  bags: ["bag-michael-kors", "backpack-michael-kors", "bag-northface"],
  microphones: ["microphone-dji"],
  electronics: ["iphone-17", "iphone-16", "iphone-15", "iphone-14", "iphone-13", "iphone-12", "galaxy-s", "ipad", "macbook", "ssd-samsung", "ssd-sandisk", "steam-deck", "switch", "vr-meta-quest", "apple-watch", "watch-garmin", "speaker-jbl", "dyson"],
};

export const TOTAL_SEARCHES = CATEGORIES.length;
