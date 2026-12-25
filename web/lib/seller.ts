/** Sellers need at least this many days on Marktplaats; equals `authenticity.min_seller_age_days` in /config.json. */
export const MIN_SELLER_DAYS = 90;

/** What the scanner knows about a listing's seller. */
export type SellerInfo = { id: string; days: number; since: string; type: string | null };

const UNITS: Array<[RegExp, number]> = [[/jaar|jaren|year/, 365], [/maand|month/, 30], [/week|weken/, 7], [/dag|day/, 1], [/uur|uren|minu|vandaag|zojuist|hour/, 0]];

/** Marktplaats' "activeSinceDiff" ("10 jaar", "7 maanden", "3 weken") in days. Mirrors `seller_age_days` in /bot.py. */
export function sellerAgeDays(text: string | null | undefined): number | null {
  const lowered = String(text || "").toLowerCase();
  const count = Number(lowered.match(/\d+/)?.[0] ?? 1);
  for (const [unit, days] of UNITS) if (unit.test(lowered)) return count * days;
  return null;
}

function plural(value: number, one: string, few: string, many: string): string {
  const last = value % 10, lastTwo = value % 100;
  if (last === 1 && lastTwo !== 11) return one;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
  return many;
}

/** "10 лет", "7 месяцев", "3 недели", "1 день". */
export function tenureLabel(days: number): string {
  const make = (value: number, one: string, few: string, many: string) => value + " " + plural(value, one, few, many);
  if (days >= 365) return make(Math.floor(days / 365), "год", "года", "лет");
  if (days >= 60) return make(Math.floor(days / 30), "месяц", "месяца", "месяцев");
  if (days >= 14) return make(Math.floor(days / 7), "неделя", "недели", "недель");
  return make(Math.max(0, Math.floor(days)), "день", "дня", "дней");
}

export type SellerCheck = { status: "live" | "gone" | "unknown"; days: number | null };

/** Seller tenure and availability from a listing page's embedded data. */
export function parseSellerPage(html: string): SellerCheck {
  if (/"isReserved"\s*:\s*true/.test(html)) return { status: "gone", days: null };
  const block = html.match(/"seller":\{"id":\d+[\s\S]{0,1500}/)?.[0] ?? "";
  const days = sellerAgeDays(block.match(/"activeSinceDiff":"([^"]{1,40})"/)?.[1]);
  return { status: "live", days };
}

/** Opens a few listing pages, a couple at a time, within the time budget. Unanswered pages are "unknown". */
export async function checkSellers(urls: string[], deadline: number, fetcher: typeof fetch = fetch): Promise<Map<string, SellerCheck>> {
  const results = new Map<string, SellerCheck>();
  const queue = [...urls];
  const worker = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      const left = deadline - Date.now();
      if (left < 800) return;
      try {
        const response = await fetcher(url, {
          headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36", Accept: "text/html", "Accept-Language": "nl-NL,nl;q=0.9" },
          signal: AbortSignal.timeout(Math.min(6000, left)), cache: "no-store",
        });
        if (response.status === 404 || response.status === 410) results.set(url, { status: "gone", days: null });
        else if (response.ok) results.set(url, parseSellerPage(await response.text()));
        else if (response.status === 403 || response.status === 429) return; // limited: asking more would prolong it
      } catch { /* stays unknown */ }
    }
  };
  await Promise.all([worker(), worker()]);
  return results;
}
