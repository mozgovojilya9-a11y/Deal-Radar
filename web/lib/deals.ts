import type { Authenticity } from "./authenticity";
import type { SellerInfo } from "./seller";

export type MarketBasis = {
  method: "nl+eu" | "nl" | "eu" | "new";
  confidence: "high" | "medium" | "low" | "retail" | "none";
  /** Condition bucket of this listing; the value is for this condition. */
  condition: "new" | "like_new" | "used" | "refurbished" | null;
  factor: number;
  /** Marktplaats and the used market abroad agree within 30%. */
  agree: boolean | null;
  /** Limited by the new price in shops. */
  capped: boolean;
  nl: { value: number; count: number; basis: "same" | "all" | "family"; spread: number | null; cheaper_than: number;
    examples: Array<{ price: number; condition: string | null; url: string; title: string; city: string | null }> } | null;
  eu: { value: number; count: number; domains: number } | null;
  new: { price: number; sources: number } | null;
  /** Reserved listings of the model: what buyers agreed to pay. */
  sold?: { value: number; count: number } | null;
};

/** How well a model sells on Marktplaats: listings of the last three weeks and how many of them found a buyer. */
export type Demand = { listed: number; reserved: number; share: number; days: number | null; level: "high" | "normal" | "low" };

export type DealStatus = "strong" | "good" | "candidate" | "reserved";

export type Deal = {
  listing_id: string;
  title: string;
  description: string | null;
  price: number;
  market_price: number | null;
  market_median_price?: number | null;
  discount: number | null;
  expected_resale_price?: number | null;
  /** Highest price that still clears the category profit floor. */
  max_offer_price?: number | null;
  opening_offer_price?: number | null;
  /** Priced by one website only: shown as waiting until a second one confirms it. */
  needs_confirmation?: boolean;
  estimated_profit?: number | null;
  profit_roi?: number | null;
  /** Profit when the item only brings what the cheap quarter of comparable listings asks. */
  profit_low?: number | null;
  market_low?: number | null;
  demand?: Demand | null;
  price_reference_type?: "market_blend" | "external_used" | "marktplaats" | "web_used" | "new_retail" | "insufficient_data";
  /** What the market value rests on: the new price, Marktplaats listings in the same condition, used prices abroad. */
  market_basis?: MarketBasis | null;
  /** Independent market value (shops, refurbishers, used platforms outside Marktplaats). */
  market_value?: number | null;
  used_price?: number | null;
  refurbished_price?: number | null;
  external_sources?: number;
  external_domains?: number;
  market_checked_at?: string | null;
  market_stale?: boolean;
  valuation_reason?: string | null;
  /** Marktplaats context only; never the market value. */
  marktplaats_median?: number | null;
  marktplaats_samples?: number;
  reserved?: boolean;
  new_price?: number | null;
  status?: DealStatus;
  market_confidence?: "high" | "preliminary" | "retail_proxy" | "none";
  market_samples?: number;
  market_sources?: Array<{ title: string; url: string; price?: number | null; price_eur?: number | null; condition?: string; item_condition?: string | null; city?: string | null; domain?: string; seen_at?: string; source?: string }>;
  market_spread?: number | null;
  match_level?: "exact" | "variant" | "similar";
  latitude?: number | null;
  longitude?: number | null;
  location_precision?: "listing" | "city";
  item_condition?: string | null;
  price_type?: string | null;
  first_detected_at?: string | null;
  evaluated_at?: string | null;
  last_seen_at?: string | null;
  next_check_at?: string | null;
  checks?: number;
  status_changed?: boolean;
  /** Deal quality 0–100 (profit, ROI, evidence, liquidity, freshness, minus risks). */
  deal_score?: number;
  score_parts?: { profit: number; roi: number; evidence: number; liquidity: number; freshness: number; risk: number };
  /** Asking price before the latest change, and when it last went down (null when it went up). */
  previous_price?: number | null;
  price_dropped_at?: string | null;
  price_history?: Array<{ price: number; at: string }>;
  /** Latest status changes (candidate → good → …), oldest first. */
  status_history?: Array<{ status: string; reason: string; at: string }>;
  /** Scanner's authenticity check of a would-be deal; "check" keeps it out of the deals and alerts. */
  authenticity?: Authenticity | null;
  seller_id?: string | null;
  /** How long the seller is on Marktplaats; deals need at least three months. */
  seller?: SellerInfo | null;
  /** Bids on the listing so far (the asking price is open to offers when price_type is MIN_BID). */
  best_bid?: number | null;
  min_bid?: number | null;
  bids?: number | null;
  views?: number | null;
  favorites?: number | null;
  /** Battery health in percent and what its wear takes off the resale price. */
  battery?: number | null;
  wear_cost?: number | null;
  delivery?: string | null;
  /** Distance from the user's location, computed by /api/deals. */
  user_distance_km?: number | null;
  evaluation_reason?: string | null;
  category_key: string;
  category_label: string;
  model_group: string | null;
  city: string | null;
  distance_km: number | null;
  listing_url: string;
  image_url: string | null;
  warning_flags: string[] | null;
  posted_at: string | null;
  detected_at: string;
  active: boolean;
};

export type ScannerStats = {
  checked: number;
  unique: number;
  duplicates: number;
  rejectedTitle: number;
  rejectedExternalLink: number;
  rejectedInvalid: number;
  rejectedPriceType: number;
  rejectedPriceRange: number;
  rejectedDistance: number;
  accepted: number;
  candidates: number;
  strongDeals: number;
  goodDeals: number;
  reviewCandidates: number;
  newDeals: number;
  alreadyPublished: number;
  rejectedAge: number;
  rejectedDateUnknown: number;
  rejectedRisk: number;
  rejectedDiscount: number;
  rejectedProfit: number;
  retailProxyEvaluated: number;
  aiReviewed?: number;
  aiRejected?: number;
  aiRescued?: number;
  candidateNoMarket: number;
  candidatePreliminary: number;
  primaryRejected: number;
  rejectedTotal: number;
  failedQueries: number;
  queryCount: number;
  finishedAt: string;
  rejectedAccessory?: number;
  newListings?: number;
  evaluated?: number;
  awaitingRecheck?: number;
  promoted?: number;
  demoted?: number;
  verifiedInactive?: number;
  livenessChecked?: number;
  /** Searches of one model in the price band where a deal would be, and the listings they brought. */
  zoneRequests?: number;
  zoneListings?: number;
  pagesOpened?: number;
  rejectedNewSeller?: number;
  sellerUnknown?: number;
  technicalErrors?: number;
  rejectedSpread?: number;
  geocoded?: number;
  cachedCandidatesReevaluated?: number;
  sourceHealth?: Record<string, { ok: number; failed: number; parsed: number; lastError: string | null }>;
  externalOfferDomains?: Record<string, number>;
  externalResearched?: number;
  externalValued?: number;
  durationSeconds?: number;
  listingsPerMinute?: number;
  avgMsPerListing?: number;
  fetchSeconds?: number;
  retries?: number;
  valued?: number;
  externalQueued?: number;
  rejectedReserved?: number;
  reservedRemoved?: number;
};

export type CatalogCounts = {
  feed: number;
  matched: number;
  unknownLocation: number;
  outsideRadius: number;
  byStatus: Record<"strong" | "good" | "candidate", number>;
};

export type FunnelStage = { stage: string; passed: number; rejected: number; reasons: Record<string, number> };
export type RunRecord = {
  startedAt: string; finishedAt: string | null; durationSeconds: number; fetchSeconds: number | null;
  received: number; unique: number; evaluated: number; valued: number; best: number; good: number; watchlist: number;
  rejected: number; newListings: number; newDeals: number; errors: number; retries: number;
  externalResearched: number; reservedRemoved: number; catalogSize: number; catalogProfit: number;
};
/** Scanner runs summed per UTC day (last 90 days); the catalogue fields are the day's last run. */
export type RunDay = {
  day: string; runs: number; received: number; unique: number; newListings: number; newDeals: number; errors: number;
  durationSeconds: number; best: number; good: number; catalogSize: number; catalogProfit: number;
};
export type PriceChange = { key: string; value: number; previous: number; change: number; checkedAt: string; previousAt: string };
/** A model buyers take fast: share of listings already reserved, usual days until a buyer, usual asking price. */
export type FastMover = { name: string; category_key: string; category_label: string; price: number; listed: number; reserved: number; share: number; days: number | null };
export type RejectedDeal = {
  listing_id: string; title: string; price: number; market_value: number | null; estimated_profit: number | null;
  listing_url: string | null; category_label: string; category_key: string; reason: string; image_url?: string | null;
};

export type DealFeed = {
  valuationVersion?: number;
  updatedAt: string | null;
  scannedAt?: string | null;
  scannerStats?: ScannerStats | null;
  deals: Deal[];
  funnel?: FunnelStage[];
  runHistory?: RunRecord[];
  runDaily?: RunDay[];
  priceChanges?: PriceChange[];
  fastMovers?: FastMover[];
  rejected?: RejectedDeal[];
};
