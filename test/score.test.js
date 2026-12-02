// No network in here on purpose: the scoring rules are the part that must not
// silently change, so they are pinned by assertions instead of by a live API.
import test from 'node:test';
import assert from 'node:assert/strict';

import { scoreToken, DIMENSIONS } from '../src/score.js';
import { parseArgs } from '../src/cli.js';
import { renderReport, usd } from '../src/report.js';

const healthyMint = { exists: true, mintAuthority: null, freezeAuthority: null, decimals: 6, supply: 1_000_000 };
const ownedMint = { exists: true, mintAuthority: 'DepLoyer111', freezeAuthority: 'DepLoyer111', decimals: 6, supply: 1_000_000 };

const healthyMarket = {
  source: 'test',
  priceUsd: 0.42,
  priceChange24h: 5,
  liquidityUsd: 900_000,
  deepestPoolUsd: 700_000,
  volume24h: 250_000,
  fdvUsd: 4_000_000,
  oldestPoolHours: 24 * 90,
  buys24h: 700,
  sells24h: 300,
  pools: [{ reserveUsd: 700_000 }],
};

const healthyHolders = { available: true, accounts: 20, top1Share: 0.04, top10Share: 0.28 };
const concentratedHolders = { available: true, accounts: 20, top1Share: 0.62, top10Share: 0.95 };

function dim(result, key) {
  return result.dimensions.find((item) => item.key === key);
}

test('a token with revoked authorities, deep liquidity and spread holders scores clear', () => {
  const result = scoreToken({ market: healthyMarket, mint: healthyMint, holders: healthyHolders });
  assert.equal(result.verdict.key, 'clear');
  assert.ok(result.scoreOutOf100 >= 75, `expected >=75, got ${result.scoreOutOf100}`);
  assert.equal(dim(result, 'authorities').score, 1);
});

test('a live mint authority is penalised heavily and named in the note', () => {
  const result = scoreToken({ market: healthyMarket, mint: ownedMint, holders: healthyHolders });
  const authorities = dim(result, 'authorities');
  assert.ok(authorities.score <= 0.15, `expected <=0.15, got ${authorities.score}`);
  assert.match(authorities.note, /mint new tokens/);
  assert.match(authorities.note, /freeze your wallet/);
});

test('thin liquidity and a fresh pool drag a concentrated token to avoid', () => {
  const result = scoreToken({
    market: { ...healthyMarket, liquidityUsd: 8_000, deepestPoolUsd: 3_000, oldestPoolHours: 2 },
    mint: ownedMint,
    holders: concentratedHolders,
  });
  assert.equal(result.verdict.key, 'avoid');
  assert.ok(result.scoreOutOf100 < 35);
});

test('missing holder data is scored neutral instead of guessed', () => {
  const result = scoreToken({ market: healthyMarket, mint: healthyMint, holders: { available: false } });
  assert.equal(dim(result, 'concentration').score, 0.5);
  assert.match(dim(result, 'concentration').note, /unavailable/);
});

test('weights add up to one', () => {
  const total = DIMENSIONS.reduce((sum, item) => sum + item.weight, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `weights sum to ${total}`);
});

test('the weakest dimension is the one with the lowest weighted contribution', () => {
  const result = scoreToken({
    market: { ...healthyMarket, liquidityUsd: 20_000, deepestPoolUsd: 9_000 },
    mint: healthyMint,
    holders: healthyHolders,
  });
  assert.equal(result.weakest.key, 'liquidity');
});

test('report renders the mint and the verdict, and formats money readably', () => {
  const judgement = scoreToken({ market: healthyMarket, mint: healthyMint, holders: healthyHolders });
  const text = renderReport({
    mint: 'So11111111111111111111111111111111111111112',
    checkedAt: '2026-12-02T00:00:00.000Z',
    market: healthyMarket,
    solana: { mint: healthyMint, holders: healthyHolders },
    judgement,
  });
  assert.match(text, /So11111111111111111111111111111111111111112/);
  assert.match(text, /No obvious red flags/);
  assert.match(text, /What to check yourself/);
  assert.equal(usd(900_000), '$900.0k');
  assert.equal(usd(4_000_000), '$4.00M');
});

test('argument parsing accepts the forms people actually type', () => {
  assert.deepEqual(parseArgs(['Mint111', '--json']), {
    mint: 'Mint111', json: true, help: false, version: false, rpc: null, save: null,
  });
  assert.equal(parseArgs(['--rpc=https://x', 'Mint']).rpc, 'https://x');
  assert.equal(parseArgs(['Mint', '--save', 'a.json']).save, 'a.json');
  assert.throws(() => parseArgs(['--nope']), /unknown option/);
});