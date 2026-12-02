// Loads .env from the current working directory without pulling in a dependency.
// Values already present in process.env win, so `COINGECKO_API_KEY=... node src/cli.js`
// behaves the same as an .env file.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadEnv(cwd = process.cwd()) {
  const file = resolve(cwd, '.env');
  if (!existsSync(file)) return { file: null, loaded: 0 };

  let loaded = 0;
  const text = readFileSync(file, 'utf8');

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eq = line.indexOf('=');
    if (eq === -1) continue;

    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!key || key in process.env) continue;
    process.env[key] = value;
    loaded += 1;
  }

  return { file, loaded };
}

export function readConfig(env = process.env) {
  const plan = (env.COINGECKO_PLAN || 'demo').toLowerCase();
  const key = (env.COINGECKO_API_KEY || '').trim();

  return {
    plan,
    key,
    rpc: (env.SOLANA_RPC || 'https://api.mainnet-beta.solana.com').trim(),
    holderRpc: (env.HOLDER_RPC || '').trim(),
    proxy: (env.CG_PROXY || '').trim(),
    timeoutMs: Number(env.HTTP_TIMEOUT_MS || 20000),
  };
}