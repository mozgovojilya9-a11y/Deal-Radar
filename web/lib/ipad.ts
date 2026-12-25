/**
 * iPads: one generation has many names ("9e gen", "2021", "M4") and one name many generations ("iPad Pro 11").
 * The release year is the identity. Mirrors `ipad_release` in /bot.py; both are checked against /ipad_fixtures.json.
 */
const GENERATIONS: Record<string, Record<number, number>> = {
  "pro12.9": { 1: 2015, 2: 2017, 3: 2018, 4: 2020, 5: 2021, 6: 2022 }, pro11: { 1: 2018, 2: 2020, 3: 2021, 4: 2022 },
  air: { 1: 2013, 2: 2014, 3: 2019, 4: 2020, 5: 2022, 6: 2024, 7: 2025, 8: 2026 },
  mini: { 1: 2012, 2: 2013, 3: 2014, 4: 2015, 5: 2019, 6: 2021, 7: 2024 },
  base: { 5: 2017, 6: 2018, 7: 2019, 8: 2020, 9: 2021, 10: 2022, 11: 2025 },
};
const CHIPS: Record<string, Record<string, number>> = {
  pro: { a12x: 2018, a12z: 2020, m1: 2021, m2: 2022, m4: 2024, m5: 2025 },
  air: { a14: 2020, m1: 2022, m2: 2024, m3: 2025, m4: 2026 }, mini: { a12: 2019, a15: 2021, a17: 2024 },
  base: { a13: 2021, a14: 2022, a16: 2025 },
};
const CHIP = /\b(m[1-5]|a1[2-7][xz]?)\b/gi;
const ORDINAL = /\b(\d{1,2})\s*(?:e|de|ste|th|rd|nd|st)?\s*[.-]?\s*gen(?:eratie|eration)?\b|\bgen(?:eratie|eration)?\.?\s*(\d{1,2})\b/gi;
const PENCIL = /\bpencil\s*\(?(?:pro|usb-?c?|\d(?:\s*(?:e|de|nd|st))?(?:\s*gen\w*)?)?\)?/gi;
const NAMED: Record<string, RegExp> = {
  air: /\bair\s*([1-8])(?![\d.,]|\s*(?:gb|inch))/g, mini: /\bmini\s*([1-7])(?![\d.,]|\s*gb)/g,
  base: /\bipad\s*([5-9]|10)(?![\d.,]|\s*(?:gb|inch|"|”|2\b|9\b))/g,
};

function ipadLine(head: string): "pro" | "air" | "mini" | "base" {
  return /\bpro\b/.test(head) ? "pro" : /\bair\b/.test(head) ? "air" : /\bmini\b/.test(head) ? "mini" : "base";
}

/** Family and release year; the year is null when nobody named the generation or the names contradict each other. */
export function ipadRelease(title: string, description = ""): { family: string; year: number | null } {
  const head = title.replace(PENCIL, " ").toLowerCase();
  const line = ipadLine(head);
  let family: string = line;
  if (line === "pro") {
    const size = head.match(/\b(12[.,\s]?9|13|11|10[.,]5|9[.,]7)(?!\s*(?:gb|gen|e\b|%))/)?.[1].replace(/[,\s]/, ".");
    family = size ? "pro" + (size === "129" ? "12.9" : size) : "pro";
  }
  const years = new Set([...Object.values(GENERATIONS[family] ?? {}), ...Object.values(CHIPS[line])]
    .filter((year) => (family !== "pro13" || year >= 2024) && (family !== "pro12.9" || year <= 2022)));
  const named = (text: string, whole: boolean) => {
    const found = new Set<number>();
    let wrong = false;
    for (const [, chip] of text.matchAll(CHIP)) {
      const year = CHIPS[line][chip.toLowerCase()];
      if (year) found.add(year);
      else if (whole || /^m/i.test(chip)) wrong = true;
    }
    for (const match of text.matchAll(ORDINAL)) {
      const year = GENERATIONS[family]?.[Number(match[1] || match[2])];
      if (year) found.add(year);
    }
    if (whole) {
      if (NAMED[line]) for (const match of text.matchAll(NAMED[line])) found.add(GENERATIONS[line][Number(match[1])]);
      if (!found.size) for (const [, year] of text.matchAll(/\b(20[12]\d)\b/g)) if (years.has(Number(year))) found.add(Number(year));
    }
    return { found, wrong };
  };
  const own = named(head, true);
  const body = description.replace(PENCIL, " ").toLowerCase();
  const about = [...body.matchAll(/(?:ipad|model|chip|processor|generatie)[^.\n]{0,40}|\b(?:m[1-5]|a1\d[xz]?)[\s-]*(?:chip|processor)/g)].map((match) => match[0]).join(" ");
  const told = named(about, false);
  if (own.wrong || told.wrong || own.found.size > 1 || /\bipad\s*\d\s*\/\s*\d\b/.test(head)) return { family, year: null };
  if (own.found.size && told.found.size && ![...own.found].some((year) => told.found.has(year))) return { family, year: null };
  const chosen = own.found.size ? own.found : told.found;
  return { family, year: chosen.size === 1 ? [...chosen][0] : null };
}

/**
 * Rewrites an iPad name to one wording: "ipad 9e generatie 64gb" and "ipad 2021 64gb" both become
 * "ipad 64gb ipadrel2021". The scanner's hint carries the year itself ("rel2021"). Other text stays as it is.
 */
export function canonicalIpad(text: string): string {
  if (!/\bipad\b/i.test(text) || /\bipadrel20/i.test(text)) return text;
  const hinted = text.match(/\brel(20\d\d)\b/i)?.[1];
  const year = hinted ? Number(hinted) : ipadRelease(text).year;
  if (!year) return text;
  const line = ipadLine(text.replace(PENCIL, " ").toLowerCase());
  // The screen size says nothing more once the generation is known; only the Pro and the new Air come in two sizes.
  const sized = line === "pro" ? text : text.replace(/\b(?:10[.,\s]?[259]|9[.,\s]?7|8[.,\s]?3|7[.,\s]?9)\b(?!\s*gb)(?:\s*(?:inch|["”]))?/gi, " ");
  return sized.replace(/\brel20\d\d\b/gi, " ").replace(CHIP, " ").replace(ORDINAL, " ").replace(/\b20[12]\d\b/g, " ")
    .replace(line === "air" ? /\b(air)\s*[1-8](?![\d.,]|\s*(?:gb|inch))/gi : line === "mini" ? /\b(mini)\s*[1-7](?![\d.,]|\s*gb)/gi
      : line === "base" ? /\b(ipad)\s*(?:[5-9]|10)(?![\d.,]|\s*(?:gb|inch|"|”))/gi : /(?!)/g, "$1 ")
    .replace(/\s+/g, " ").trim() + " ipadrel" + year;
}
