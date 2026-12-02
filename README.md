# soltoken-check

One command that answers the only question that matters before buying a Solana token:
**if I buy this, can I get my money back?**

It reads the token's market (pools, liquidity, volume, trade counts) and the token's mint
account (who can still mint, who can still freeze, how old the oldest pool is), then prints a
score with the reason behind every number.

```
  USD Coin (USDC)
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v

  WARN  65/100  Workable, but one of these numbers is doing the heavy lifting.   (scored on 4/5 signals, 22% of the weight estimated)

  Price and pools
    price            $1.00  24h 0.0%
    liquidity        $314.46M   deepest pool it trades in $9.97B
    volume 24h       $596.05M
    pools            8   oldest 215.4d
    trades 24h       42272 buys / 39188 sells
```

![The five numbers, rendered](docs/screenshot.png)

## Install

Node 22.18 or newer, no dependencies.

```bash
git clone https://github.com/Jonesc2321601/soltoken-check
cd soltoken-check
cp .env.example .env      # optional, see below

node src/cli.js <mint>            # the report
node src/cli.js <mint> --json     # the same data for an agent or a script
node src/cli.js <mint> --save report.json
```

Optional `npx` path once published: `npx soltoken-check <mint>`.

### Environment

`.env` lives in the working directory; real environment variables win over it.
Nothing here is required. The tool runs with no configuration at all.

| key | why you would set it |
| --- | --- |
| `COINGECKO_API_KEY` | unlocks the Coingecko onchain endpoints (richer pool + trade fields) |
| `COINGECKO_PLAN` | `demo` or `pro`; picks `x-cg-demo-api-key` vs `x-cg-pro-api-key` |
| `SOLANA_RPC` | your own RPC; the public one works but rate-limits |
| `HOLDER_RPC` | an RPC that allows `getTokenLargestAccounts` (free Helius/QuickNode tiers do); without it, holder concentration is reported as *not read* instead of guessed |
| `CG_PROXY` | prefix for a relay, e.g. `https://r.jina.ai/`, for networks that cannot reach the API directly |
| `HTTP_TIMEOUT_MS` | request timeout, default 20000 |

`.env.example` is the template and contains no keys. The tool never needs one committed.

## How the Coingecko API is used

Two endpoints, both onchain:

- `GET /onchain/networks/solana/tokens/{mint}/pools`: the pools this token trades in, with
  `reserve_in_usd`, `volume_usd.h24`, `transactions.h24.{buys,sells}` and `pool_created_at`.
  Exit liquidity and pool age come from here; the oldest pool is the age signal.
- `GET /onchain/networks/solana/tokens/{mint}/info`: name, symbol, price, fdv, market cap.

Without a key the same shapes are read from Coingecko's public GeckoTerminal dataset
(`api.geckoterminal.com/api/v2`), so the tool works for a judge who has no key. The
report always prints which source produced the numbers.

Fields used, and why: `reserve_in_usd` answers *can I exit*; `pool_created_at` answers *is this
an hour old*; `transactions.h24` answers *which way the money went*; `volume_usd.h24` and
`fdv_usd` give the ratio a human reads as "is anyone actually trading this".

## How Solana is used

Read-only JSON-RPC, three methods:

- `getAccountInfo` (jsonParsed) on the mint → `mintAuthority` and `freezeAuthority`. This is the
  part no chart shows: a live mint authority means the supply can be inflated against you, a live
  freeze authority means your wallet can be frozen mid-trade.
- `getTokenLargestAccounts` → holder concentration (top 1 and top 10 share of the sampled supply).
  The public endpoint rate-limits this method; the tool says *not read* and marks that part of the
  score as estimated rather than inventing a number.
- supply and decimals come from the same mint account, so token amounts are always in UI units.

## Scoring

| signal | weight | what moves it |
| --- | --- | --- |
| exit liquidity | 0.28 | total pool liquidity and the deepest single pool, log-scaled |
| supply control | 0.22 | live mint authority −0.55, live freeze authority −0.35 |
| holder concentration | 0.22 | top 10 above 25% of supply, top 1 above 5% |
| age | 0.16 | under 6h scores 0.08, under 24h 0.30, over 30d 1.0 |
| trade flow | 0.12 | share of buys in the last 24h |

Thresholds: 75+ no obvious red flags, 55+ workable, 35+ several risks, below that avoid.
When a signal could not be read, its weight is flagged as estimated and the header says how much
of the score is estimated, so a thin report never looks like a confident one.

Every report ends with the three things the data cannot see: whether a sell goes through
(honeypot / transfer fee / pause), who is behind the token, and whether the top wallet is a
locked treasury.

## Tests

```bash
node test/score.test.js      # or: npm test
```

The scoring rules are pinned by assertions with fake data, so no network is needed to verify them.

## Demo

Live page: <https://jonesc2321601.github.io/soltoken-check/>. It renders five real reports (USDC,
wrapped SOL, BONK, JUP, WIF) that the CLI produced, from `demo/` (the same files are copied to
`docs/` for Pages). Each report is a snapshot; the CLI is what does live checks.

Walkthrough video (56 s, no audio narration, captions on screen):
<https://jonesc2321601.github.io/soltoken-check/demo.mp4>. The demo page embeds the same file.

## What is new since 2026-12-01

Everything: this repository was created on 2026-12-02 for the Coingecko × Superteam "Long Tail"
hackathon, Consumer Apps track. There is no earlier codebase being repackaged.

## Licence

MIT.