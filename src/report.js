// Rendering. The text report is the product: one screen, no marketing, and a
// closing list of things the numbers cannot see so nobody mistakes a green
// score for a safety guarantee.

const BAR = 'abcdefgh'; // no-op anchor so bundlers keep the file order obvious

function usd(value) {
  if (value == null || !Number.isFinite(value)) return 'n/a';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`;
  if (value >= 1) return `$${value.toFixed(2)}`;
  return `$${value.toPrecision(3)}`;
}

function pct(value) {
  if (value == null || !Number.isFinite(value)) return 'n/a';
  return `${(value * 100).toFixed(1)}%`;
}

function hours(value) {
  if (value == null || !Number.isFinite(value)) return 'unknown';
  if (value < 48) return `${value.toFixed(1)}h`;
  return `${(value / 24).toFixed(1)}d`;
}

function bar(score, width = 12) {
  const filled = Math.round(Math.min(1, Math.max(0, score)) * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

const VERDICT_GLYPH = {
  clear: 'OK  ',
  caution: 'WARN',
  risky: 'RISK',
  avoid: 'STOP',
};

export function renderReport(result) {
  const { mint, market, solana, judgement, checkedAt } = result;
  const lines = [];

  const name = [market.name, market.symbol && `(${market.symbol})`].filter(Boolean).join(' ');
  lines.push('');
  lines.push(`  ${name || 'Unknown token'}`);
  lines.push(`  ${mint}`);
  lines.push('');

  const glyph = VERDICT_GLYPH[judgement.verdict.key] ?? '????';
  const used = judgement.dimensions.filter((item) => !item.estimated).length;
  const partial = judgement.estimatedShare > 0
    ? `   (scored on ${used}/${judgement.dimensions.length} signals, ${Math.round(judgement.estimatedShare * 100)}% of the weight estimated)`
    : '';
  lines.push(`  ${glyph}  ${judgement.scoreOutOf100}/100  ${judgement.verdict.headline}${partial}`);
  lines.push('');

  lines.push('  Price and pools');
  lines.push(`    price            ${usd(market.priceUsd)}${market.priceChange24h == null ? '' : `  24h ${market.priceChange24h.toFixed(1)}%`}`);
  lines.push(`    liquidity        ${usd(market.liquidityUsd)}   deepest pool it trades in ${usd(market.deepestPoolUsd)}`);
  lines.push(`    volume 24h       ${usd(market.volume24h)}`);
  lines.push(`    fdv              ${usd(market.fdvUsd)}`);
  lines.push(`    pools            ${market.pools?.length ?? 0}   oldest ${hours(market.oldestPoolHours)}`);
  if (market.buys24h != null && market.sells24h != null) {
    lines.push(`    trades 24h       ${market.buys24h} buys / ${market.sells24h} sells`);
  }
  lines.push('');

  lines.push('  Supply control');
  lines.push(`    mint authority   ${solana.mint.mintAuthority ?? 'revoked'}`);
  lines.push(`    freeze authority ${solana.mint.freezeAuthority ?? 'revoked'}`);
  lines.push(`    decimals         ${solana.mint.decimals}`);
  if (solana.holders?.available) {
    lines.push(`    top 1 / top 10   ${pct(solana.holders.top1Share)} / ${pct(solana.holders.top10Share)}`);
  } else {
    lines.push(`    top 1 / top 10   unavailable${solana.holders?.reason ? ` — ${solana.holders.reason}` : ''}`);
  }
  lines.push('');

  lines.push('  Score breakdown');
  for (const item of judgement.dimensions) {
    lines.push(`    ${item.label.padEnd(30)} ${bar(item.score)} ${String(Math.round(item.score * 100)).padStart(3)}  (weight ${item.weight.toFixed(2)})`);
    lines.push(`      ${item.note}`);
  }
  lines.push('');

  lines.push('  What to check yourself — these are outside the data');
  lines.push('    - whether a sell actually goes through (honeypot / transfer fee / pause)');
  lines.push('    - who is behind the token, and whether the liquidity is locked');
  lines.push('    - whether the top wallet is the deployer or a locked treasury');
  lines.push('');
  lines.push(`  data: ${market.source} + Solana RPC   checked ${checkedAt}`);
  lines.push('');

  return lines.join('\n');
}

export function renderJson(result) {
  return JSON.stringify(result, null, 2);
}

export { usd, pct, hours, bar };