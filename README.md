# Weekend Gap

**When Wall Street closes, Solana keeps pricing US stocks. Did it get Monday right?**

**Live report: https://tradersirin-hash.github.io/weekend-gap/**, rebuilt by a scheduled GitHub Actions workflow: through the weekend, on Monday after the open for the scorecard, and after US closes. · **Demo video (2:20):** https://youtu.be/JfGK1bIq19I (also on X: https://x.com/TraderSirin/status/2130384550962557423)

**What is new here.** The Builder Kit's tokenized-stocks recipe shows how much one token moves while the US market is closed. Weekend Gap checks whether that move was *right*: for every weekend and holiday since July 2025 and every liquid tokenized stock, it scores the Solana price against the gap the stock actually opened with, cross-checks the score on independent prices, and reads the issuers' mint activity and Scaled UI multipliers from Solana. [Details below](#compared-with-the-builder-kit-recipe).

Weekend Gap is a weekly research report on tokenized US stocks and ETFs on Solana. Every weekend and holiday, it measures:

- how far each stock's Solana price moved while no US venue traded the stock;
- whether that move pointed the same way as the gap at the next open, and how much of the "Monday opens where Friday closed" error it removed;
- how far apart the same stock trades across issuers (xStocks, Backpack, Ondo…) and across Solana pools, by market session.

Each break becomes an edition with a scorecard. A season page pools every break since tokenized stocks reached Solana, and a page per stock shows its weekends, issuers, pools and mint data. It reports measured facts with the method and makes no buy or sell calls.

Built for *Long Tail: a Coingecko API Hackathon on Solana* (Analytics, Data & Media track). All code was written during the hackathon, from 3 December 2026.

| This weekend | Season | One stock |
|---|---|---|
| ![The edition for the weekend of Nov 28–29, 2026](docs/edition.jpg) | ![Season: 78 breaks since July 2025](docs/season.jpg) | ![TSLA: weekends, issuers and Solana price](docs/stock.jpg) |

## What it found

From the season page (live numbers move a little with every build; the page has the current ones):

- **Direction, mostly yes.** On about 64% of more than 1,500 scored stock-weekends since July 2025, the Solana price at 8:00 PM ET the evening before the open pointed the same way as the gap the stock opened with.
- **Size, mostly no.** At that moment the Solana price had removed less than a tenth of the error of assuming the stock reopens at its last close. By 9:00 AM ET, after US overnight and pre-market trading, it had removed more than a third. The weekend price follows the news; the gap gets priced once US venues reopen.
- **Issuers stay out of it.** The market is shut for about 31% of the hours, but the issuers' mint authorities signed under 1% (Backpack) and about 5% (xStocks) of their Solana transactions in those hours. Over the weekend the price is left to the pools.

## For judges

How each point in the track's "What judges look for" is covered, with where to check it:

| Criterion | Evidence |
|---|---|
| **Usefulness:** a real problem for a specific user; would someone use it next week? | For people who hold, trade, make markets in or write about tokenized US stocks on Solana, the question every weekend is whether the Solana price means anything before Wall Street reopens. Each Monday a new edition answers it with a scorecard, and the weekend before that, a live view shows each stock's move so far. Next week: the edition for Dec 12–13 is scored on Monday, Dec 14. Each stock has its own page, and writers can embed a live card for one stock (`embed.html?id=nvidia`). |
| **Coingecko data at work** | Nine endpoints ([below](#how-coingecko-api-is-used)), from the RWA issuer lists to hourly onchain pool OHLCV. Two Analyst endpoints serve as independent cross-checks of the result, not as decoration. The site lists every call behind the current build, with counts, at the bottom of *This weekend*. |
| **Execution:** works end to end; a judge can run it from the README | `npm run serve` works right after cloning, because the built data is in the repository. `npm run data` rebuilds everything with an Analyst key, a Demo key or no key at all. `npm test` runs the calendar, measurement, report and page tests. There are no npm dependencies. A scheduled GitHub Actions workflow rebuilds and deploys the live site. |
| **Solana integration** | Every price is a Solana DEX pool price. Mint accounts are read with `getMultipleAccounts` (Token-2022, Scaled UI Amount multipliers, scheduled changes). The issuers' mint-authority transactions are read with `getSignaturesForAddress` and split by market session ([below](#how-solana-is-used)). |
| **Design and demo** | A 2:20 captioned demo video (link at the top). Each edition opens with a plain-language lead and its headline numbers, then the chart and the scorecard. The live site works on a phone (checked at 375 px wide). |

The track's lens, *"is the insight original and accurate, and would people share it?"*, point by point:

- **Original.** Weekend Gap scores the weekend price of tokenized stocks against the next open, break by break since they reached Solana. The Builder Kit recipe on the same topic describes moves and does not score them ([comparison](#compared-with-the-builder-kit-recipe)). The findings above, a weak forecast that sharpens once US venues reopen and issuers that almost never mint while the market is shut, come from this measurement.
- **Accurate.**
  - All four prices of a stock come from the same pool.
  - Thin and extreme rows are excluded in plain view and counted.
  - Every break is re-scored on Coingecko's all-venue tokenized price, on Coingecko's own pool choice, at later reference times and on liquid pools only. The season page shows each result next to the main one.
  - The NYSE calendar, with its holidays and early closes, is tested.
  - The [Method page](https://tradersirin-hash.github.io/weekend-gap/method.html) states the limits, including how a past scorecard can change when a token joins or leaves the universe, with a real example.
  - Every figure in the editions, the season page and the stock pages is computed by `npm run data` from the API responses and the chain; none is entered by hand.
- **Shareable.**
  - Every edition has its own link (`?e=2026-12-07`).
  - Each edition has a "Share this edition" text with a copy button.
  - A link to the site unfurls with the newest scorecard in the preview: the build writes it into the page's Open Graph and X card tags.
  - Writers get an embeddable live card per stock.

## Compared with the Builder Kit recipe

The Long Tail Builder Kit's tokenized-stocks recipe has a section on price moves while the US market is closed. For one token, it splits 30 days of hourly `/coins/{id}/market_chart` prices by NYSE session and lists the token's last four closed-market moves. Weekend Gap shares no code with it. It goes further in these ways:

| | Builder Kit recipe, section 5 | Weekend Gap |
|---|---|---|
| Question | How much does a token move while the market is closed? | Was that move right about the next open? |
| Score | None | Direction called, error removed against "reopens at the last close", gap priced in |
| Coverage | One token, last 30 days | Every liquid tokenized stock and ETF, every break since July 2025, kept as editions |
| Price | Aggregate coin price | The stock's most traded Solana pool, at the last close, at 8:00 PM ET (US overnight venues reopen), 9:00 AM and 10:00 AM ET |
| Checks | None | All-venue tokenized price, Coingecko's own pool choice, later reference times, liquid pools only |
| Solana chain data | None | Scaled UI multipliers and scheduled changes per mint; issuer mint-authority transactions by session |
| Issuers and pools | Lists them | Hour-by-hour price spread between issuers and pools, by session |

The same comparison is on the [Method page](https://tradersirin-hash.github.io/weekend-gap/method.html#builder-kit).

## Run it

Requirements: Node.js 20 or newer. No npm packages are needed.

```bash
git clone https://github.com/tradersirin-hash/weekend-gap
cd weekend-gap
cp .env.example .env       # Windows PowerShell: Copy-Item .env.example .env
```

Put your Coingecko API key in `.env` (`COINGECKO_API_KEY=…`, and `COINGECKO_PLAN=pro` for an Analyst or other paid key, `demo` for a free Demo key). `npm run key` checks it without printing it: plan, rate limit, monthly call credits left, and whether the Analyst-only endpoints answer. If the key is rejected or has expired, `npm run data` stops before fetching anything, so the last good build stays in place.

| Key | What `npm run data` builds |
|---|---|
| Analyst (or any paid plan) | Every liquid tokenized stock and ETF on Solana, every break since July 2025, plus the all-venue reference check |
| Demo | The same universe, six months of history |
| None | A reduced build on public keyless access: the 25 most traded tokens, two pools each, 120 days. Keyless access is rate limited, so the first run takes a while (about an hour); later runs reuse the cache |

```bash
npm run key      # optional: check the key in .env (never printed)
npm run data     # fetch from the Coingecko API and Solana, then build site/data
npm run serve    # open http://localhost:5173
npm test         # calendar and measurement tests
```

The repository already includes a built `site/data`, so `npm run serve` works straight after cloning. API responses are cached in `cache/`, so a weekly rebuild only fetches what is new, and after one `npm run data`, `npm run data -- --offline` rebuilds the report from that fetched dataset without any network calls.

The site is plain static files in `site/` and can be hosted anywhere (GitHub Pages, Netlify, Vercel). The browser never sees an API key: the key is only used by `npm run data`. The live report is built by `.github/workflows/report.yml`, which runs the tests, then `npm run data` with the key stored as the repository secret `COINGECKO_API_KEY`, and publishes `site/` to GitHub Pages only if the build succeeds.

## How Coingecko API is used

Coingecko data is the whole report. The build calls these endpoints (the site lists the calls and their counts behind each build under *This weekend*):

| Endpoint | Used for |
|---|---|
| `/rwas/issuers/list`, `/rwas/issuers/{id}` | Every issuer of tokenized stocks and its tokens on every chain, to find the Solana mints |
| `/rwas/markets` | Which stock or ETF each token tracks, with its tokenized market cap across chains |
| `/rwas/{id}?tokens=true` | Confirms each Solana mint belongs to that stock (Analyst key) |
| `/onchain/networks/solana/tokens/multi/{addresses}` | Solana liquidity and 24h volume for every candidate token, 30 per call |
| `/onchain/networks/solana/tokens/{address}/pools` | The pools each token trades in, with DEX and pair |
| `/onchain/networks/solana/pools/{pool_address}/ohlcv/hour` | Hourly USD price and volume per pool: every number in the scorecards |
| `/rwas/{id}/market_chart` | Hourly all-venue tokenized price (every issuer, every chain, CEX and DEX): an independent second reference for the gap at the open (Analyst key) |
| `/onchain/networks/solana/tokens/{address}/ohlcv/hour` | Hourly price on Coingecko's most liquid pool for each token: every break is re-measured on it, to check the result does not hinge on this report's pool choice (Analyst key) |

With an Analyst key, pool OHLCV history reaches back to the first weekend of tokenized stocks on Solana (July 2025). With a Demo key, six months; the keyless build reads 120 days. Every chart and table on the site carries "Data by Coingecko API".

## How Solana is used

- **Solana onchain market data.** Every price in the report is a Solana DEX pool price (Raydium, Orca, Meteora and others), read through the Coingecko onchain endpoints. The question the report answers is about Solana itself: how well Solana's 24/7 markets price US stocks while their home market is closed.
- **Solana mint accounts.** The build reads every token mint straight from Solana with JSON-RPC `getMultipleAccounts` (`jsonParsed`). Tokenized stocks are Token-2022 mints, many with the Scaled UI Amount extension, whose multiplier the issuer changes to pass on dividends and splits. A change that takes effect during a break would look like a price gap without any news, so Weekend Gap shows each mint's current and scheduled multiplier and flags breaks that contain a scheduled change. It also shows the token program, extensions, supply on Solana and pause state.
- **Issuer activity on Solana.** Each issuer creates its tokens with mint authorities (xStocks signs every token with one key, Backpack uses one key per token). The build reads every transaction those keys signed over the report period (`getSignaturesForAddress`) and splits them by US market session. Each edition shows how many transactions the issuers signed before the close, while the market was shut and after the open: the onchain side of why weekend prices are left to the pools.

## Method in short

For every market break and every stock with enough Solana liquidity, on the stock's most traded Solana pool in the week before the close:

- **last close**: price at the regular close (4:00 PM ET, 1:00 PM on early-close days);
- **weekend call**: price at 8:00 PM ET the evening before the next session, when US overnight venues reopen; between the end of after-hours and this moment no US venue trades the stock;
- **reference**: price at 10:00 AM ET on the next session, 30 minutes after the open.

Monday gap = reference ÷ last close − 1. Weekend move = weekend call ÷ last close − 1. *Direction called* when both have the same sign (gaps under 0.25% are not scored). *Error removed* = 1 − Σ|gap − move| ÷ Σ|gap|. A gap or weekend move above 25% is excluded as a likely corporate action or pool glitch, and so is a break with no trade near the close or the reference; excluded rows stay visible and are counted. The full method, thresholds and limits are on the site's Method page and in `src/analysis.mjs`.

## Project layout

```
scripts/build-data.mjs   fetch, then build site/data
scripts/check-key.mjs    checks the key in .env without printing it
scripts/serve.mjs        static server
src/coingecko.mjs        API client: pro, demo or keyless; disk cache; adaptive rate limiting; call log
src/universe.mjs         issuers -> Solana tokens -> liquidity -> stock or ETF -> pools
src/candles.mjs          hourly pool OHLCV in cacheable windows
src/solana.mjs           mint accounts over Solana JSON-RPC
src/analysis.mjs         measurements and scores (pure functions)
src/report.mjs           editions, season, per-stock files
src/pagemeta.mjs         link-preview tags and the lead line written into site/*.html at build time
site/                    the report (static HTML, CSS and ES modules, no build step)
site/lib/calendar.js     NYSE sessions, holidays and early closes in US Eastern time
test/                    node:test suites
docs/                    README screenshots
.github/workflows/       scheduled rebuild and GitHub Pages deploy
```

## Not advice

Weekend Gap reports how prices behaved. It does not recommend buying, selling or holding any token and makes no judgement about any issuer or venue. Tokenized stocks may not be available where you live.

## License

MIT
