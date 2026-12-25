import { NextRequest, NextResponse } from "next/server";
import { offerLimits, profitFloors, resaleEconomics, PROFITABILITY } from "@/lib/economics";
import { isMarktplaats, researchMarket, type ResearchProgress } from "@/lib/market-research";
import { understandQuery } from "@/lib/query-understanding";
import { MIN_SELLER_DAYS, checkSellers, tenureLabel } from "@/lib/seller";
import { requireAccess } from "@/lib/access";
import { visitorAllowed, visitorFrom } from "@/lib/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/**
 * Manual product research: the listings are strictly Marktplaats (with the user's postcode and
 * radius). Other sites only supply the independent market value and are never offered for buying.
 */
export async function POST(request: NextRequest) {
  let body: {
    initData?: string; query?: string; maxPrice?: number | null; minPrice?: number | null;
    includeUsed?: boolean; includeNew?: boolean; includeRefurbished?: boolean;
    postcode?: string | null; radiusKm?: number | null; stream?: boolean; pages?: number;
  };
  try { body = await request.json() as typeof body; }
  catch { return NextResponse.json({ error: "Некорректный JSON." }, { status: 400, headers: HEADERS }); }
  const visitor = visitorFrom(request, body.initData || "");
  const denied = await requireAccess(request, body);
  if (denied) return denied;
  if (!visitorAllowed(visitor, "research", { perMinute: 5, webPerMinute: 3, webPerDay: 15 })) {
    return NextResponse.json({ error: visitor.telegram ? "Лимит исследований: не более 5 запусков в минуту." : "Лимит поиска для веб-версии: до 3 в минуту и 15 в день." }, { status: 429, headers: HEADERS });
  }

  const rawQuery = String(body.query || "").trim().replace(/\s+/g, " ");
  // Russian product words, typos and spacing -> a clean model query.
  const understood = understandQuery(rawQuery);
  const query = understood.query;
  if (query.length < 3 || query.length > 120) return NextResponse.json({ error: "Укажите модель (от 3 до 120 символов)." }, { status: 400, headers: HEADERS });
  const includeUsed = body.includeUsed !== false;
  const includeNew = body.includeNew !== false;
  const includeRefurbished = body.includeRefurbished !== false;
  if (!includeUsed && !includeNew && !includeRefurbished) {
    return NextResponse.json({ error: "Выбери хотя бы один источник: б/у, новые или восстановленные." }, { status: 400, headers: HEADERS });
  }
  const maxPrice = Number.isFinite(Number(body.maxPrice)) && Number(body.maxPrice) > 0 ? Number(body.maxPrice) : null;
  const minPrice = Number.isFinite(Number(body.minPrice)) && Number(body.minPrice) > 0 ? Number(body.minPrice) : null;
  const postcode = typeof body.postcode === "string" && /^\d{4}\s?[A-Z]{2}$/i.test(body.postcode.trim()) ? body.postcode.trim().toUpperCase().replace(/\s/g, "") : null;
  const radiusKm = Number.isFinite(Number(body.radiusKm)) && Number(body.radiusKm) > 0 ? Math.min(400, Number(body.radiusKm)) : null;

  const marketplacePages = Number.isFinite(Number(body.pages)) ? Math.max(1, Math.min(10, Number(body.pages))) : 5;

  const started = Date.now();
  const run = async (onProgress?: (event: ResearchProgress) => void) => {
    const research = await researchMarket(query, {
      onProgress,
      includeNew, includeUsed, includeRefurbished, maxPrice,
      marktplaatsOnly: true,
      location: postcode && radiusKm ? { postcode, distanceKm: radiusKm } : undefined,
      budgetMs: 45000,
      // Up to 5 Marktplaats pages of 30 listings.
      marketplacePages,
    });
    // Market value: independent sources only. Marktplaats offers are the things you can buy.
    const valuation = research.valuation;
    const newSeg = research.segments.new;
    const basisIsNew = valuation.marketValue === null && newSeg.count >= 2 && new Set(newSeg.domains).size >= 2;
    const resaleBasis = valuation.conservativeValue ?? (basisIsNew ? newSeg.median : null);
    const valued = research.marketplace.offers
      .filter((offer) => isMarktplaats(offer.domain) && (maxPrice === null || offer.price <= maxPrice) && (minPrice === null || offer.price >= minPrice))
      .map((offer) => {
        const economics = resaleBasis ? resaleEconomics(offer.price, resaleBasis, basisIsNew) : null;
        // Far below the independent market value: fakes, parts or scams are flagged, never "deals".
        const suspicious = valuation.marketValue !== null && offer.price < valuation.marketValue * 0.4;
        const floors = profitFloors(offer.price);
        const status = suspicious ? "suspicious"
          : economics && valuation.confidence === "high" && economics.profit >= floors.minProfit && economics.roi >= Math.max(floors.minRoi, PROFITABILITY.strong_min_roi) ? "strong"
          : economics && valuation.confidence !== "none" && economics.profit >= floors.minProfit && economics.roi >= floors.minRoi ? "good" : "candidate";
        const limits = economics && !suspicious && (status === "strong" || status === "good") ? offerLimits(offer.price, economics.netSale, floors.minProfit, floors.minRoi) : null;
        return { ...offer, maxOffer: limits?.maxOffer ?? null, openingOffer: limits?.openingOffer ?? null, estimatedProfit: suspicious ? null : economics?.profit ?? null, profitRoi: suspicious ? null : economics?.roi ?? null, status,
          warning: suspicious ? "Цена в " + (valuation.marketValue! / offer.price).toFixed(1) + " раза ниже рынка — вероятна подделка или мошенничество" : null };
      })
      .sort((a, b) => Number(a.status === "suspicious") - Number(b.status === "suspicious") || (b.estimatedProfit ?? -Infinity) - (a.estimatedProfit ?? -Infinity));
    // The same rule as the radar: a deal needs a seller with three months on Marktplaats. The best ones are checked.
    const toCheck = valued.filter((offer) => offer.status === "strong" || offer.status === "good").slice(0, 16);
    const sellers = await checkSellers(toCheck.map((offer) => offer.url), Math.min(Date.now() + 12_000, started + 55_000));
    const checked = new Set(toCheck.map((offer) => offer.url));
    const listings = valued.flatMap((offer) => {
      if (offer.status !== "strong" && offer.status !== "good") return [offer];
      const seller = sellers.get(offer.url);
      if (seller?.status === "gone") return [];
      if (seller?.days != null && seller.days < MIN_SELLER_DAYS) return [{ ...offer, status: "suspicious", estimatedProfit: null, profitRoi: null, maxOffer: null, openingOffer: null,
        warning: "Продавец на Marktplaats всего " + tenureLabel(seller.days) + " — риск обмана" }];
      if (seller?.days == null) return [{ ...offer, status: "candidate", warning: checked.has(offer.url) ? "Стаж продавца не удалось проверить — посмотри его профиль" : "Стаж продавца не проверен" }];
      return [{ ...offer, sellerDays: seller.days }];
    }).sort((a, b) => Number(a.status === "suspicious") - Number(b.status === "suspicious"));
    const warnings = [
      ...(valuation.marketValue === null ? ["Рыночная стоимость не определена: " + valuation.reason + ". Цены Marktplaats как замена не используются."] : []),
      ...(research.providersUsed.length === 0 ? ["Все поисковые системы сейчас ограничили запросы; показаны объявления Marktplaats, рыночная цена считается по прямому поиску других сайтов."] : []),
      ...(research.rejected.variants ? [research.rejected.variants + " предложений другой версии/комплектации не смешаны с этой моделью."] : []),
      "Цены объявлений — цены предложений, а не завершённых сделок.",
    ];
    return {
      query, originalQuery: rawQuery, corrections: understood.corrections, identity: { searchName: research.identity.searchName, aliases: research.identity.aliases, modelCodes: research.identity.modelCodes },
      checkedAt: research.checkedAt, durationMs: research.durationMs,
      location: postcode && radiusKm ? { postcode, radiusKm } : null,
      segments: research.segments,
      valuation,
      marketplace: research.marketplace.stats,
      resale: resaleBasis ? { basis: resaleBasis, basisLabel: basisIsNew ? "новая цена × " + PROFITABILITY.new_resale_factor : valuation.reason } : null,
      listings: listings.slice(0, 200),
      offers: research.offers.slice(0, 40),
      rejected: research.rejected, variantExamples: research.variantExamples,
      search: { queries: research.queries, providers: research.providersUsed, pagesFetched: research.pagesFetched, pagesWithPrices: research.pagesWithPrices,
        failedProviders: [...new Set(research.attempts.filter((attempt) => !attempt.ok).map((attempt) => attempt.provider))].filter((name) => !research.providersUsed.includes(name)) },
      warnings,
    };
  };

  // Streaming answer: one JSON object per line — progress events while sources answer, then the result.
  if (body.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (line: unknown) => { try { controller.enqueue(encoder.encode(JSON.stringify(line) + "\n")); } catch { /* client went away */ } };
        try {
          send({ type: "result", data: await run((event) => send({ type: "progress", event })) });
        } catch (error) {
          console.error("Deal Radar research failed:", error);
          send({ type: "error", error: RESEARCH_FAILED });
        }
        try { controller.close(); } catch { /* already closed */ }
      },
    });
    return new Response(stream, { headers: { ...HEADERS, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
  }

  try {
    return NextResponse.json(await run(), { headers: HEADERS });
  } catch (error) {
    console.error("Deal Radar research failed:", error);
    return NextResponse.json({ error: RESEARCH_FAILED }, { status: 502, headers: HEADERS });
  }
}

const RESEARCH_FAILED = "Исследование не удалось. Попробуй ещё раз.";
