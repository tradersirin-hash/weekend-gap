// Hourly OHLCV for a Solana pool, priced in USD per unit of our token.
// Endpoint: /onchain/networks/solana/pools/{pool_address}/ohlcv/hour
//
// History is read in fixed 960-hour windows (before_timestamp on aligned boundaries), so windows that are
// fully in the past are cached for good and a weekly rebuild only refetches the newest one.
const WINDOW_S = 960 * 3600;

/**
 * @returns {Promise<number[][]>} candles [tsSeconds, open, high, low, close, volumeUsd], oldest first
 */
export async function poolCandles(cg, pool, mint, { fromMs, toMs = Date.now() }) {
  const startS = Math.floor(Math.max(fromMs, pool.createdAt || 0) / 1000);
  const nowS = Math.floor(Date.now() / 1000);
  const byTs = new Map();
  for (let b = Math.ceil(toMs / 1000 / WINDOW_S) * WINDOW_S; b > startS; b -= WINDOW_S) {
    const recent = b > nowS - 2 * 86400;
    let d;
    try {
      d = await cg.get(
        `/onchain/networks/solana/pools/${pool.address}/ohlcv/hour`,
        { aggregate: 1, before_timestamp: b, limit: 1000, currency: "usd", token: mint },
        { tpl: "/onchain/networks/{network}/pools/{pool_address}/ohlcv/{timeframe}", ttl: recent ? 30 * 60e3 : Infinity },
      );
    } catch (err) {
      // the keyless and Demo plans stop at 6 months of history
      if (err.status === 400 || err.status === 401 || err.status === 403) break;
      throw err;
    }
    const list = d?.data?.attributes?.ohlcv_list || [];
    for (const c of list) byTs.set(c[0], c.map(Number));
    if (!list.length) break;
  }
  return [...byTs.values()].filter((c) => c[0] >= startS - WINDOW_S).sort((a, b) => a[0] - b[0]);
}
