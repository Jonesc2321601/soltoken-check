// Everything that comes from Solana itself rather than from a price chart.
// A mint account tells you whether the supply can still be inflated (mint
// authority) or frozen (freeze authority) — the two facts a buyer cannot see
// in a chart. Largest-accounts gives holder concentration, but the public
// endpoint rate-limits that method, so it is optional and degrades loudly.
import { rpcCall } from './http.js';

function toUiAmount(info) {
  if (!info) return 0;
  const raw = Number(info.amount ?? 0);
  const decimals = Number(info.decimals ?? 0);
  return raw / 10 ** decimals;
}

export async function readMint(rpcUrl, mint) {
  const account = await rpcCall(rpcUrl, 'getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
  const value = account?.value;

  if (!value) {
    return { exists: false, owner: null, supply: 0, decimals: 0, mintAuthority: null, freezeAuthority: null };
  }

  const parsed = value.data?.parsed?.info ?? {};
  return {
    exists: true,
    owner: value.owner ?? null,
    supply: toUiAmount(parsed),
    decimals: Number(parsed.decimals ?? 0),
    mintAuthority: parsed.mintAuthority ?? null,
    freezeAuthority: parsed.freezeAuthority ?? null,
  };
}

export async function readHolderConcentration(rpcUrl, mint, supplyUi) {
  let holders;
  try {
    const res = await rpcCall(rpcUrl, 'getTokenLargestAccounts', [mint]);
    holders = (res?.value ?? []).map((row) => toUiAmount(row));
  } catch (error) {
    const limited = /429|Too many requests|rate/i.test(error.message);
    return {
      available: false,
      accounts: 0,
      top1Share: null,
      top10Share: null,
      reason: limited
        ? 'this RPC rate-limits getTokenLargestAccounts; set HOLDER_RPC to an endpoint that allows it'
        : error.message.slice(0, 120),
    };
  }

  const total = holders.reduce((sum, value) => sum + value, 0) || supplyUi || 0;
  if (!total || holders.length === 0) {
    return { available: false, accounts: holders.length, top1Share: null, top10Share: null, reason: 'no token accounts returned' };
  }

  const sorted = [...holders].sort((a, b) => b - a);
  return {
    available: true,
    accounts: sorted.length,
    top1Share: sorted[0] / total,
    top10Share: sorted.slice(0, 10).reduce((sum, value) => sum + value, 0) / total,
    reason: null,
  };
}

export async function readSolanaSide(rpcUrl, mint, { holderRpc = '' } = {}) {
  const mintInfo = await readMint(rpcUrl, mint);
  if (!mintInfo.exists) return { mint: mintInfo, holders: null };
  const holders = await readHolderConcentration(holderRpc || rpcUrl, mint, mintInfo.supply);
  return { mint: mintInfo, holders };
}