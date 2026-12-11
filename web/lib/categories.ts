export type Category = { key: string; label: string; group: string };

export const CATEGORY_GROUPS = [
  "Телефоны и планшеты", "Компьютеры", "Игровые консоли", "Наушники и аудио", "Камеры и объективы",
  "Техника для дома", "Умные часы", "Обычные часы", "Сумки и рюкзаки", "Очки", "LEGO",
] as const;

export const CATEGORIES: Category[] = [
  { key: "iphone-17", label: "iPhone 17 / Air", group: "Телефоны и планшеты" },
  { key: "iphone-16", label: "iPhone 16", group: "Телефоны и планшеты" },
  { key: "iphone-15", label: "iPhone 15", group: "Телефоны и планшеты" },
  { key: "iphone-14", label: "iPhone 14", group: "Телефоны и планшеты" },
  { key: "iphone-13", label: "iPhone 13", group: "Телефоны и планшеты" },
  { key: "iphone-12", label: "iPhone 12", group: "Телефоны и планшеты" },
  { key: "galaxy-s", label: "Samsung Galaxy S", group: "Телефоны и планшеты" },
  { key: "ipad", label: "iPad", group: "Телефоны и планшеты" },
  // Discovery (whole Marktplaats sections, models that sell often): labels match config.json "discovery".
  { key: "mp-phones", label: "Телефоны других моделей", group: "Телефоны и планшеты" },
  { key: "mp-tablets", label: "Планшеты и e-readers", group: "Телефоны и планшеты" },
  { key: "macbook", label: "MacBook Air / Pro", group: "Компьютеры" },
  { key: "steam-deck", label: "Steam Deck", group: "Компьютеры" },
  { key: "ssd-samsung", label: "SSD Samsung T7–T9", group: "Компьютеры" },
  { key: "ssd-sandisk", label: "SSD SanDisk Extreme", group: "Компьютеры" },
  { key: "mp-computers", label: "Ноутбуки, компьютеры и мониторы", group: "Компьютеры" },
  { key: "mp-pc-parts", label: "Видеокарты и процессоры", group: "Компьютеры" },
  { key: "ps5", label: "PlayStation 5", group: "Игровые консоли" },
  { key: "switch", label: "Nintendo Switch 2", group: "Игровые консоли" },
  { key: "vr-meta-quest", label: "Meta Quest 3 / 3S", group: "Игровые консоли" },
  { key: "mp-consoles", label: "Другие консоли и VR", group: "Игровые консоли" },
  { key: "airpods-max", label: "AirPods Max", group: "Наушники и аудио" },
  { key: "headphones-sony", label: "Наушники Sony", group: "Наушники и аудио" },
  { key: "speaker-jbl", label: "Колонки JBL", group: "Наушники и аудио" },
  { key: "microphone-dji", label: "Микрофоны DJI", group: "Наушники и аудио" },
  { key: "mp-audio", label: "Наушники, колонки и проекторы", group: "Наушники и аудио" },
  { key: "camera-sony", label: "Камеры Sony", group: "Камеры и объективы" },
  { key: "camera-canon", label: "Камеры Canon", group: "Камеры и объективы" },
  { key: "lens-sony-fe", label: "Объективы Sony FE", group: "Камеры и объективы" },
  { key: "action-camera-gopro", label: "GoPro", group: "Камеры и объективы" },
  { key: "camera-dji-osmo", label: "DJI Osmo Pocket / Action", group: "Камеры и объективы" },
  { key: "drones", label: "Дроны DJI", group: "Камеры и объективы" },
  { key: "mp-photo", label: "Фото, видео и дроны", group: "Камеры и объективы" },
  { key: "dyson", label: "Dyson", group: "Техника для дома" },
  { key: "mp-home", label: "Кофемашины и техника для дома", group: "Техника для дома" },
  { key: "apple-watch", label: "Apple Watch", group: "Умные часы" },
  { key: "watch-garmin", label: "Garmin", group: "Умные часы" },
  { key: "watch-tissot", label: "Tissot", group: "Обычные часы" },
  { key: "watch-diesel", label: "Diesel", group: "Обычные часы" },
  { key: "watch-boss", label: "Hugo Boss", group: "Обычные часы" },
  { key: "watch-tommy", label: "Tommy Hilfiger", group: "Обычные часы" },
  { key: "bag-michael-kors", label: "Сумки Michael Kors", group: "Сумки и рюкзаки" },
  { key: "backpack-michael-kors", label: "Рюкзаки Michael Kors", group: "Сумки и рюкзаки" },
  { key: "bag-northface", label: "The North Face", group: "Сумки и рюкзаки" },
  { key: "rayban", label: "Ray-Ban Meta", group: "Очки" },
  { key: "mp-lego", label: "LEGO", group: "LEGO" },
];

export function categoryLabel(key: string): string {
  return CATEGORIES.find((item) => item.key === key)?.label || key;
}

export function groupOf(key: string): string {
  return CATEGORIES.find((item) => item.key === key)?.group || "Другое";
}
