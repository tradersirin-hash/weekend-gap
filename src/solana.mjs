// Reads token mint accounts straight from Solana (JSON-RPC getMultipleAccounts, jsonParsed).
//
// Why: tokenized stocks on Solana are Token-2022 mints, and several use the ScaledUiAmount extension. Its
// multiplier changes when the issuer passes on a dividend or a split, and a change that takes effect over a
// weekend shows up as a price jump that is not market news. The report reads the current and scheduled
// multiplier for every mint and flags any break that contains a scheduled change. It also reads the supply
// on Solana.
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const TOKEN_LEGACY = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export async function readMints(rpcUrl, mints) {
  const out = {};
  let slot = null;
  for (let i = 0; i < mints.length; i += 100) {
    const batch = mints.slice(i, i + 100);
    const res = await rpc(rpcUrl, "getMultipleAccounts", [batch, { encoding: "jsonParsed", commitment: "confirmed" }]);
    slot = res.context?.slot ?? slot;
    res.value.forEach((acc, j) => {
      out[batch[j]] = acc ? parseMint(acc) : null;
    });
  }
  return { slot, readAt: Date.now(), mints: out };
}

export function parseMint(acc) {
  const info = acc.data?.parsed?.info || {};
  const ext = Object.fromEntries((info.extensions || []).map((e) => [e.extension, e.state || {}]));
  const decimals = info.decimals;
  const scaled = ext.scaledUiAmountConfig;
  const multiplier = scaled ? Number(scaled.multiplier) : 1;
  const supplyRaw = info.supply ? BigInt(info.supply) : 0n;
  const supply = Number(supplyRaw) / 10 ** decimals;
  return {
    program: acc.owner === TOKEN_2022 ? "Token-2022" : acc.owner === TOKEN_LEGACY ? "Token" : acc.owner,
    mintAuthority: info.mintAuthority || null,
    decimals,
    supply, // raw supply in whole tokens
    uiSupply: supply * multiplier, // what wallets display
    scaledUiAmount: scaled
      ? {
          multiplier,
          newMultiplier: Number(scaled.newMultiplier),
          newMultiplierEffective: Number(scaled.newMultiplierEffectiveTimestamp) * 1000 || null,
        }
      : null,
    paused: ext.pausableConfig ? Boolean(ext.pausableConfig.paused) : null,
    extensions: Object.keys(ext),
  };
}

/**
 * Block times of every transaction signed by an account since fromMs (getSignaturesForAddress, newest first,
 * 1,000 per page). Used on issuers' mint authorities: new tokens are minted by that account, so its activity
 * shows when an issuer creates supply on Solana.
 * @returns {Promise<{times:number[], failed:number, complete:boolean}>} times in ms, oldest first
 */
export async function signerActivity(rpcUrl, address, fromMs, { maxPages = 30 } = {}) {
  const times = [];
  let failed = 0;
  let before;
  for (let page = 0; page < maxPages; page++) {
    const res = await rpc(rpcUrl, "getSignaturesForAddress", [address, { limit: 1000, before, commitment: "confirmed" }]);
    for (const s of res) {
      if (!s.blockTime) continue;
      if (s.blockTime * 1000 < fromMs) return { times: times.reverse(), failed, complete: true };
      if (s.err) failed++;
      else times.push(s.blockTime * 1000);
    }
    if (res.length < 1000) return { times: times.reverse(), failed, complete: true };
    before = res[res.length - 1].signature;
    await new Promise((r) => setTimeout(r, 400));
  }
  return { times: times.reverse(), failed, complete: false };
}

async function rpc(url, method, params, attempt = 0) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(30000),
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    return rpc(url, method, params, attempt + 1);
  }
  if (!res.ok) throw new Error(`Solana RPC ${method}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error && attempt < 4 && /try again|timeout|unavailable/i.test(body.error.message || "")) {
    await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
    return rpc(url, method, params, attempt + 1);
  }
  if (body.error) throw new Error(`Solana RPC ${method}: ${body.error.message}`);
  return body.result;
}
