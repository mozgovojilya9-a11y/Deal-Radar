import { NextRequest, NextResponse } from "next/server";
import { researchMarket } from "@/lib/market-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** One fixed product, so the check cannot be used to make the server fetch arbitrary pages. */
const PROBE_PRODUCT = "Apple Watch Series 10 46mm";
const PROBE_TTL_MS = 10 * 60 * 1000;
let probe: { at: number; value: Promise<unknown> } | null = null;

/** Which price sources answer this deployment's servers (shops often block data-centre IPs). */
async function sourceProbe() {
  const research = await researchMarket(PROBE_PRODUCT, {
    includeMarketplace: false, fresh: true, budgetMs: 25000,
    // Quota-limited providers are not spent on a health check.
    grounding: false, tavilyQueries: 0,
  });
  const offers = research.offers;
  const countBy = (segment: string) => offers.filter((offer) => offer.segment === segment)
    .reduce((acc, offer) => { acc[offer.domain] = (acc[offer.domain] || 0) + 1; return acc; }, {} as Record<string, number>);
  return {
    product: PROBE_PRODUCT,
    sources: Object.fromEntries(Object.entries(research.sourceHealth).map(([name, health]) => [name, { ok: health.ok, parsed: health.parsed, error: health.error || null }])),
    searchEngines: [...new Set(research.attempts.map((attempt) => attempt.provider + ": " + (attempt.ok ? "ok" : attempt.error || "нет результатов")))].slice(0, 10),
    newOffers: countBy("new"), usedOffers: countBy("used"),
    newPrice: research.valuation.newValue, marketValue: research.valuation.marketValue,
  };
}

/**
 * Public, secret-free health check: which search keys are configured on this deployment
 * (true/false only, never the values) and which commit is live. `?sources=1` also shows which
 * price sources answer this deployment (cached for 10 minutes).
 */
export async function GET(request: NextRequest) {
  const present = (name: string) => Boolean(process.env[name] && String(process.env[name]).trim().length > 0);
  let sources: unknown;
  if (request.nextUrl.searchParams.get("sources") === "1") {
    if (!probe || Date.now() - probe.at > PROBE_TTL_MS) probe = { at: Date.now(), value: sourceProbe().catch((error) => ({ error: String(error).slice(0, 200) })) };
    sources = await probe.value;
  }
  return NextResponse.json({
    commit: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7) || null,
    environment: process.env.VERCEL_ENV || null,
    region: process.env.VERCEL_REGION || null,
    search: {
      tavily: present("TAVILY_API_KEY"),
      tavilyKeyLooksValid: /^tvly-/.test(String(process.env.TAVILY_API_KEY || "").trim()),
      braveApi: present("BRAVE_SEARCH_API_KEY"),
      googleCse: present("GOOGLE_CSE_KEY") && present("GOOGLE_CSE_CX"),
      gemini: present("GEMINI_API_KEY"),
    },
    ...(sources ? { sources } : {}),
    checkedAt: new Date().toISOString(),
  }, { headers: { "Cache-Control": "no-store" } });
}
