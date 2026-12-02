// The judgement layer. Every dimension is a pure function of the collected data
// so it can be tested without network access, and every score ships with the
// sentence a person actually needs to read.

const clamp = (value, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, value));

function logScore(value, { good, bad }) {
  if (value == null || !Number.isFinite(value) || value <= 0) return 0;
  if (value >= good) return 1;
  if (value <= bad) return 0.05;
  const t = (Math.log10(value) - Math.log10(bad)) / (Math.log10(good) - Math.log10(bad));
  return clamp(0.05 + t * 0.95);
}

export const DIMENSIONS = [
  {
    key: 'liquidity',
    label: 'Can you get out again',
    weight: 0.28,
    run({ market }) {
      const liquidity = market.liquidityUsd ?? 0;
      const pool = market.deepestPoolUsd ?? 0;
      const score = logScore(liquidity, { good: 500_000, bad: 10_000 }) * 0.6 + logScore(pool, { good: 250_000, bad: 5_000 }) * 0.4;
      const note = liquidity
        ? `${Math.round(liquidity).toLocaleString('en-US')} USD of pool liquidity, deepest pool ${Math.round(pool).toLocaleString('en-US')} USD.`
        : 'No pool data returned — treat as unlisted.';
      return { score, note, estimated: !liquidity };
    },
  },
  {
    key: 'authorities',
    label: 'Who can still change the rules',
    weight: 0.22,
    run({ mint }) {
      if (!mint.exists) {
        return { score: 0, note: 'This address is not a mint account on Solana.', estimated: false };
      }
      const parts = [];
      let score = 1;
      if (mint.mintAuthority) {
        score -= 0.55;
        parts.push('the deployer can still mint new tokens');
      } else {
        parts.push('mint authority is revoked');
      }
      if (mint.freezeAuthority) {
        score -= 0.35;
        parts.push('the deployer can freeze your wallet');
      } else {
        parts.push('freeze authority is revoked');
      }
      return { score: clamp(score), note: parts.join(', ') + '.', estimated: false };
    },
  },
  {
    key: 'concentration',
    label: 'How much one wallet can dump',
    weight: 0.22,
    run({ holders }) {
      if (!holders?.available || holders.top10Share == null) {
        return {
          score: 0.5,
          note: `Holder distribution unavailable${holders?.reason ? ` (${holders.reason})` : ''} — not scored.`,
          estimated: true,
        };
      }
      const top1 = holders.top1Share ?? 0;
      const top10 = holders.top10Share ?? 0;
      const score = clamp(1 - Math.max(0, top10 - 0.25) * 1.25) * 0.65 + clamp(1 - Math.max(0, top1 - 0.05) * 1.1) * 0.35;
      return {
        score: clamp(score),
        note: `top wallet holds ${(top1 * 100).toFixed(1)}%, top 10 hold ${(top10 * 100).toFixed(1)}% of the sampled supply.`,
        estimated: false,
      };
    },
  },
  {
    key: 'age',
    label: 'How long it has existed',
    weight: 0.16,
    run({ market }) {
      const hours = market.oldestPoolHours;
      if (hours == null) return { score: 0.2, note: 'No pool creation date — likely new or unlisted.', estimated: true };
      let score;
      if (hours < 6) score = 0.08;
      else if (hours < 24) score = 0.3;
      else if (hours < 24 * 7) score = 0.55;
      else if (hours < 24 * 30) score = 0.8;
      else score = 1;
      const read = hours < 48 ? `${hours.toFixed(1)} hours` : `${(hours / 24).toFixed(1)} days`;
      return { score, note: `oldest pool is ${read} old.`, estimated: false };
    },
  },
  {
    key: 'flow',
    label: 'Which way the money is going',
    weight: 0.12,
    run({ market }) {
      const buys = market.buys24h;
      const sells = market.sells24h;
      if (buys == null || sells == null || buys + sells === 0) {
        return { score: 0.5, note: 'No 24h trade counts available — not scored.', estimated: true };
      }
      const buyShare = buys / (buys + sells);
      const score = clamp(0.25 + buyShare * 0.75);
      return {
        score,
        note: `${buys} buys vs ${sells} sells in the last 24h (${(buyShare * 100).toFixed(0)}% buys).`,
        estimated: false,
      };
    },
  },
];

export const VERDICTS = [
  { floor: 0.75, key: 'clear', headline: 'No obvious red flags in the public data.' },
  { floor: 0.55, key: 'caution', headline: 'Workable, but one of these numbers is doing the heavy lifting.' },
  { floor: 0.35, key: 'risky', headline: 'Several things a seller could use against you.' },
  { floor: 0, key: 'avoid', headline: 'This is the shape of a token that takes money from buyers.' },
];

export function scoreToken({ market, mint, holders }) {
  const dimensions = DIMENSIONS.map((dimension) => {
    const { score, note, estimated } = dimension.run({ market, mint, holders });
    return {
      key: dimension.key,
      label: dimension.label,
      weight: dimension.weight,
      score: clamp(score),
      note,
      estimated: Boolean(estimated),
    };
  });

  const total = dimensions.reduce((sum, item) => sum + item.score * item.weight, 0);
  const weakest = [...dimensions].sort((a, b) => a.score * a.weight - b.score * b.weight)[0];
  const verdict = VERDICTS.find((candidate) => total >= candidate.floor);
  const estimatedShare = dimensions
    .filter((item) => item.estimated)
    .reduce((sum, item) => sum + item.weight, 0);

  return {
    score: total,
    scoreOutOf100: Math.round(total * 100),
    verdict,
    dimensions,
    weakest,
    estimatedShare,
  };
}