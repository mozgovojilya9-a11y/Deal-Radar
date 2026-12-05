import { test } from "node:test";
import assert from "node:assert/strict";
import { researchMarket } from "../lib/market-research";

test("the scanner's Tavily allowance limits how many searches use it; the advisor stays unlimited", async () => {
  process.env.TAVILY_API_KEY = "tvly-test-key-0123456789";
  delete process.env.GEMINI_API_KEY;
  let tavilyCalls = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://api.tavily.com/")) tavilyCalls += 1;
    return new Response(url.includes("tavily") ? JSON.stringify({ results: [] }) : "", { status: 200 });
  }) as typeof fetch;
  const options = { includeMarketplace: false, fresh: true, budgetMs: 15000 } as const;
  await researchMarket("Apple AirPods Pro 2 USB-C", { ...options, tavilyQueries: 0 });
  assert.equal(tavilyCalls, 0);
  await researchMarket("Apple AirPods Pro 2 USB-C", { ...options, tavilyQueries: 1 });
  assert.equal(tavilyCalls, 1);
  tavilyCalls = 0;
  await researchMarket("Apple AirPods Pro 2 USB-C", options);
  assert.ok(tavilyCalls > 1);
});
