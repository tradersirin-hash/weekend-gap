// Which tokenized US stocks and ETFs on Solana the report covers, and the Solana pools they trade in.
//
//   1. /rwas/issuers/{id}: each issuer's tokens; keep the ones with a Solana mint
//      (with a key, /rwas/issuers/list first, so new issuers are picked up)
//   2. /onchain/networks/solana/tokens/multi/{addresses}: Solana liquidity and volume for all of them
//   3. /rwas/markets?symbols=…: the stock or ETF each liquid token tracks, with its tokenized market data
//      (with an Analyst key, /rwas/{id}?tokens=true confirms the Solana mint belongs to that RWA)
//   4. /onchain/networks/solana/tokens/{address}/pools: the pools each one trades in
//
// Tokens followed by the previous build stay while their Solana liquidity holds, whatever the day's volume: 24h volume
// read over a weekend or holiday is close to nothing even for stocks that trade well on weekdays, and dropping them would
// rewrite their past breaks. Pools followed before stay on a lower liquidity bar. New tokens join as they qualify.
const DAY = 86400e3;

// Issuers with tokenized US stocks on Solana. Used without a key, where every call counts.
const SOLANA_ISSUERS = ["xstocks-ecosystem", "backpack-securities-ecosystem", "ondo-tokenized-assets", "securitize-ecosystem"];

// Issuers whose tokens track private companies: there is no listed market, so no weekend gap to measure.
const PRE_IPO_ISSUERS = new Set(["prestocks-ecosystem", "republic-tokenized-pre-ipo-assets", "tessera-tokenized-pre-ipo-assets"]);

const STABLE_QUOTES = new Set(["USDC", "USDT", "PYUSD", "USDG", "USD1", "USDS", "FDUSD", "AUSD"]);

export const KEEP = { reserve: 1 / 2, poolReserve: 10000 };

export async function buildUniverse(cg, { minVolume = 20000, minReserve = 50000, maxTokens = 100, maxPools = 3, previous = [], log = console.log } = {}) {
  // mint -> pool addresses the previous build followed
  const before = new Map(previous.flatMap((a) => (a.tokens || []).map((t) => [t.mint, (t.pools || []).map((p) => p.address)])));

  // 1. issuers and their Solana tokens
  let issuerIds = SOLANA_ISSUERS;
  if (cg.mode !== "keyless") {
    const list = await cg.get("/rwas/issuers/list", {}, { tpl: "/rwas/issuers/list", ttl: 7 * DAY });
    issuerIds = list.map((i) => i.id).filter((id) => !PRE_IPO_ISSUERS.has(id));
  }
  const candidates = [];
  for (const id of issuerIds) {
    const d = await cg.get(`/rwas/issuers/${id}`, {}, { tpl: "/rwas/issuers/{id}", ttl: 3 * DAY });
    for (const t of d?.tokens || []) {
      const mint = t.platforms?.solana;
      if (mint) candidates.push({ coinId: t.id, symbol: t.symbol, name: t.name, mint, issuerId: id, issuer: d.name });
    }
  }
  log(`  ${candidates.length} issuer tokens with a Solana mint`);

  // Without a key, look up Solana liquidity only for tokens of each issuer's 100 most traded RWAs
  // (/rwas/markets?issuer=…&order=volume_desc): one call per issuer instead of one per 30 mints.
  if (cg.mode === "keyless") {
    const keep = new Set();
    for (const id of issuerIds) {
      const top = await cg.get("/rwas/markets", { issuer: id, order: "volume_desc", per_page: 100 }, { tpl: "/rwas/markets", ttl: DAY });
      for (const r of top || []) keep.add(`${id}|${r.symbol.toLowerCase()}`);
    }
    const before = candidates.length;
    candidates.splice(0, candidates.length, ...candidates.filter((c) => guessesOf(c).some((g) => keep.has(`${c.issuerId}|${g}`))));
    log(`  keyless: kept ${candidates.length} of ${before} tokens that belong to each issuer's most traded RWAs`);
  }

  // 2. Solana liquidity, 30 mints per call (refetched after 6 hours, so a weekday build does not read the weekend's volume)
  const market = new Map();
  for (let i = 0; i < candidates.length; i += 30) {
    const batch = candidates.slice(i, i + 30).map((c) => c.mint);
    const d = await cg.get(`/onchain/networks/solana/tokens/multi/${batch.join(",")}`, {}, {
      tpl: "/onchain/networks/{network}/tokens/multi/{addresses}",
      ttl: 6 * 3600e3,
    });
    for (const t of d?.data || []) {
      const a = t.attributes;
      market.set(a.address, {
        volume24h: Number(a.volume_usd?.h24) || 0,
        reserve: Number(a.total_reserve_in_usd) || 0,
        priceUsd: Number(a.price_usd) || null,
      });
    }
  }
  const qualifies = (c) => c.volume24h >= minVolume && c.reserve >= minReserve;
  const stays = (c) => before.has(c.mint) && c.reserve >= minReserve * KEEP.reserve;
  const liquid = candidates
    .map((c) => ({ ...c, ...(market.get(c.mint) || { volume24h: 0, reserve: 0 }) }))
    .filter((c) => qualifies(c) || stays(c))
    // previous members first, so the cap never pushes out a token that was already covered
    .sort((a, b) => Number(before.has(b.mint)) - Number(before.has(a.mint)) || b.volume24h - a.volume24h)
    .slice(0, maxTokens);
  const kept = liquid.filter((c) => !qualifies(c)).length;
  log(`  ${liquid.length} liquid on Solana (24h volume ≥ $${minVolume.toLocaleString("en-US")}, liquidity ≥ $${minReserve.toLocaleString("en-US")}${kept ? `; ${kept} below that kept from the last build` : ""})`);

  // 3. the stock or ETF each token tracks
  const symbols = [...new Set(liquid.flatMap(guessesOf))].sort();
  const rwas = [];
  for (let i = 0; i < symbols.length; i += 100) {
    const page = await cg.get("/rwas/markets", { symbols: symbols.slice(i, i + 100).join(","), per_page: 250 }, { tpl: "/rwas/markets", ttl: DAY });
    rwas.push(...(page || []).filter((r) => r.asset_type === "stock" || r.asset_type === "etf"));
  }
  const bySymbol = new Map();
  for (const r of rwas) bySymbol.set(r.symbol.toLowerCase(), [...(bySymbol.get(r.symbol.toLowerCase()) || []), r]);

  const assets = new Map();
  for (const tok of liquid) {
    let match = null;
    for (const g of guessesOf(tok)) {
      for (const r of bySymbol.get(g) || []) {
        if (await confirms(cg, r, tok)) {
          match = r;
          break;
        }
      }
      if (match) break;
    }
    if (!match) {
      log(`  skipped ${tok.symbol} (${tok.issuer}): no listed stock or ETF matched`);
      continue;
    }
    if (!assets.has(match.id)) {
      assets.set(match.id, {
        id: match.id,
        symbol: match.symbol.toUpperCase(),
        name: match.name,
        type: match.asset_type,
        image: typeof match.image === "string" ? match.image : match.image?.small || null,
        tokenizedMarketCap: match.tokenized_market_data?.market_cap ?? null,
        tokenizedVolume24h: match.tokenized_market_data?.total_volume ?? null,
        issuersAllChains: match.issuersAllChains ?? null,
        tokens: [],
      });
    }
    assets.get(match.id).tokens.push({
      coinId: tok.coinId,
      symbol: tok.symbol,
      name: tok.name,
      mint: tok.mint,
      issuerId: tok.issuerId,
      issuer: tok.issuer,
      volume24h: tok.volume24h,
      reserve: tok.reserve,
      priceUsd: tok.priceUsd,
    });
  }

  // 4. pools per token
  for (const asset of assets.values()) {
    for (const tok of asset.tokens) {
      const d = await cg.get(`/onchain/networks/solana/tokens/${tok.mint}/pools`, { include: "dex,base_token,quote_token" }, {
        tpl: "/onchain/networks/{network}/tokens/{address}/pools",
        ttl: DAY,
      });
      const included = new Map((d?.included || []).map((x) => [x.id, x]));
      const listed = (d?.data || [])
        .map((p) => {
          const a = p.attributes;
          const baseId = p.relationships.base_token.data.id;
          const otherId = baseId === `solana_${tok.mint}` ? p.relationships.quote_token.data.id : baseId;
          const other = included.get(otherId)?.attributes;
          const dexId = p.relationships.dex.data.id;
          return {
            address: a.address,
            name: a.name,
            dex: included.get(`${dexId}`)?.attributes?.name || dexId,
            dexId,
            pairedWith: other?.symbol || otherId.replace(/^solana_/, "").slice(0, 6),
            pairedStable: STABLE_QUOTES.has((other?.symbol || "").toUpperCase()),
            reserve: Number(a.reserve_in_usd) || 0,
            volume24h: Number(a.volume_usd?.h24) || 0,
            createdAt: a.pool_created_at ? Date.parse(a.pool_created_at) : null,
          };
        })
        .sort((a, b) => b.reserve - a.reserve);
      // the largest pools now, plus the pools followed before while they are still listed with some liquidity
      const top = listed.filter((p) => p.reserve >= 20000).slice(0, maxPools);
      const prev = new Set(before.get(tok.mint) || []);
      const keptPools = listed.filter((p) => prev.has(p.address) && p.reserve >= KEEP.poolReserve && !top.includes(p));
      tok.pools = [...top, ...keptPools].slice(0, maxPools * 2);
    }
    asset.tokens = asset.tokens.filter((t) => t.pools.length);
  }

  return [...assets.values()].filter((a) => a.tokens.length).sort((a, b) => sumVol(b) - sumVol(a));
}

/**
 * Does RWA r track token tok? Checks the Solana mint against /rwas/{id}?tokens=true. Without an Analyst key, a
 * matching name (NVIDIA xStock -> Nvidia) is accepted without that call to save requests.
 */
async function confirms(cg, r, tok) {
  const first = r.name.toLowerCase().split(/[\s.,(]/)[0];
  if (!cg.analyst && tok.name.toLowerCase().includes(first)) return true;
  const info = await cg.get(`/rwas/${r.id}`, { tokens: true }, { tpl: "/rwas/{id}", ttl: 3 * DAY });
  const ok = Boolean(info?.tokens?.some((t) => t.platforms?.solana === tok.mint));
  if (ok) r.issuersAllChains = new Set(info.tokens.map((t) => t.issuer_details?.name).filter(Boolean)).size;
  return ok;
}

const sumVol = (a) => a.tokens.reduce((s, t) => s + t.volume24h, 0);

/** Candidate RWA symbols for a token symbol: NVDAx (xStocks), NVDAon (Ondo), NVDA (Backpack), wNVDAx. */
function guessesOf(tok) {
  const s = tok.symbol.toLowerCase();
  return [...new Set([s, s.replace(/x$/, ""), s.replace(/on$/, ""), s.replace(/^w/, "").replace(/x$/, "")])].filter(Boolean);
}
