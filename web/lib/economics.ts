/**
 * Resale economics. Mirrors `profitability` in /config.json used by the Python scanner;
 * web/tests/economics.test.ts asserts both stay identical.
 */
export const PROFITABILITY = {
  market_resale_factor: 0.95,
  buyer_negotiation_rate: 0.04,
  selling_fee_rate: 0.02,
  fixed_selling_cost_eur: 10,
  extra_cost_eur: 0,
  min_profit_eur: 40,
  min_roi: 0.2,
  strong_min_roi: 0.3,
  new_resale_factor: 0.62,
} as const;

/** Floors for cheap items: fewer euros, a higher return. Mirrors `profitability.price_tiers` in /config.json. */
export const PRICE_TIERS = [
  { below: 50, min_profit: 12, min_roi: 0.4 },
  { below: 100, min_profit: 18, min_roi: 0.35 },
  { below: 200, min_profit: 28, min_roi: 0.28 },
  { below: 400, min_profit: 40, min_roi: 0.22 },
] as const;

/** What a deal must bring at this asking price. */
export function profitFloors(askingPrice: number): { minProfit: number; minRoi: number } {
  const tier = PRICE_TIERS.find((row) => askingPrice < row.below);
  return tier ? { minProfit: tier.min_profit, minRoi: tier.min_roi } : { minProfit: 50, minRoi: PROFITABILITY.min_roi };
}

export type Economics = {
  resaleBasis: number;
  expectedResale: number;
  negotiation: number;
  fees: number;
  fixedCosts: number;
  netSale: number;
  profit: number;
  roi: number;
};

/** Profit after buyer negotiation, platform fee and fixed selling costs. */
export function resaleEconomics(askingPrice: number, resaleBasis: number, basisIsNewRetail = false): Economics {
  const factor = basisIsNewRetail ? PROFITABILITY.new_resale_factor : PROFITABILITY.market_resale_factor;
  const expectedResale = resaleBasis * factor;
  const negotiation = expectedResale * PROFITABILITY.buyer_negotiation_rate;
  const afterNegotiation = expectedResale - negotiation;
  const fees = afterNegotiation * PROFITABILITY.selling_fee_rate;
  const fixedCosts = PROFITABILITY.fixed_selling_cost_eur + PROFITABILITY.extra_cost_eur;
  const netSale = afterNegotiation - fees - PROFITABILITY.fixed_selling_cost_eur;
  const profit = netSale - askingPrice - PROFITABILITY.extra_cost_eur;
  const invested = askingPrice + PROFITABILITY.extra_cost_eur;
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    resaleBasis: round(resaleBasis),
    expectedResale: round(expectedResale),
    negotiation: round(negotiation),
    fees: round(fees),
    fixedCosts: round(fixedCosts),
    netSale: round(netSale),
    profit: round(profit),
    roi: invested > 0 ? Math.round((profit / invested) * 10000) / 10000 : -1,
  };
}

/** Highest price that still clears the profit and ROI floors, and a first offer, both rounded down to €5. */
export function offerLimits(askingPrice: number, netSale: number, minProfit = 50, minRoi: number = PROFITABILITY.min_roi): { maxOffer: number | null; openingOffer: number | null } {
  const limit = Math.min(netSale - minProfit, netSale / (1 + minRoi)) - PROFITABILITY.extra_cost_eur;
  if (limit < 5) return { maxOffer: null, openingOffer: null };
  const maxOffer = Math.floor(limit / 5) * 5;
  return { maxOffer, openingOffer: Math.min(maxOffer, Math.floor((askingPrice * 0.9) / 5) * 5) };
}
