#!/usr/bin/env node
// CLI: one mint in, one readable page out.
//
//   soltoken-check <mint> [--json] [--rpc <url>] [--save <file>]
//
// Exit codes: 0 scored, 1 bad usage, 2 could not read the data.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadEnv, readConfig } from './env.js';
import { collectMarketData } from './coingecko.js';
import { readSolanaSide } from './solana.js';
import { scoreToken } from './score.js';
import { renderReport, renderJson } from './report.js';

const VERSION = '0.1.0';

const USAGE = `soltoken-check ${VERSION} — look at a Solana token before you buy it

  soltoken-check <mint>              score one token
  soltoken-check <mint> --json       machine-readable output
  soltoken-check <mint> --save out.json

Options
  --rpc <url>      override SOLANA_RPC
  --json           print JSON instead of the report
  --save <file>    write the full result to a file
  --help           this text
  --version        version

Environment (or .env in the working directory)
  COINGECKO_API_KEY   optional; without it the public GeckoTerminal dataset is used
  COINGECKO_PLAN      demo | pro   (which header the key belongs to)
  SOLANA_RPC          defaults to the public mainnet endpoint
  CG_PROXY            prefix for a relay, e.g. https://r.jina.ai/
  HTTP_TIMEOUT_MS     default 20000
`;

export function parseArgs(argv) {
  const options = { mint: null, json: false, help: false, version: false, rpc: null, save: null };
  const rest = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--version' || arg === '-v') options.version = true;
    else if (arg === '--rpc') options.rpc = argv[++i] ?? null;
    else if (arg === '--save') options.save = argv[++i] ?? null;
    else if (arg.startsWith('--rpc=')) options.rpc = arg.slice(6);
    else if (arg.startsWith('--save=')) options.save = arg.slice(7);
    else if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
    else rest.push(arg);
  }

  options.mint = rest[0] ?? null;
  return options;
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function check(mint, { rpc = null, holderRpc = '', proxy = null, plan = 'demo', key = '', timeoutMs = 20000 } = {}) {
  if (!MINT_RE.test(mint)) {
    const error = new Error(`that does not look like a Solana mint address: ${mint}`);
    error.code = 'BAD_MINT';
    throw error;
  }

  const cfg = { plan, key, rpc, holderRpc, proxy, timeoutMs };
  const [solana, market] = await Promise.all([
    readSolanaSide(cfg.rpc, mint, { holderRpc: cfg.holderRpc }),
    collectMarketData(cfg, mint),
  ]);

  const judgement = scoreToken({ market, mint: solana.mint, holders: solana.holders });
  const signals = judgement.dimensions.filter((item) => !item.estimated).length;

  return {
    mint,
    checkedAt: new Date().toISOString(),
    market,
    solana,
    judgement,
    signalsUsed: signals,
    signalsTotal: judgement.dimensions.length,
  };
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error(USAGE);
    process.exit(1);
  }

  if (options.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (options.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  if (!options.mint) {
    process.stderr.write(USAGE);
    process.exit(1);
  }

  const env = loadEnv();
  const cfg = readConfig();
  if (options.rpc) cfg.rpc = options.rpc;

  let result;
  try {
    result = await check(options.mint, cfg);
  } catch (error) {
    if (error.code === 'BAD_MINT') {
      console.error(error.message);
      process.exit(1);
    }
    console.error(`could not read the data: ${error.message}`);
    process.exit(2);
  }

  const output = options.json ? renderJson(result) + '\n' : renderReport(result);
  process.stdout.write(output);

  if (options.save) {
    writeFileSync(options.save, renderJson(result) + '\n', 'utf8');
    if (!options.json) process.stderr.write(`saved ${options.save}\n`);
  }

  void env;
}

// Only run when invoked as a program. Importing this file (tests) must not
// print a report or touch the network.
const invokedDirectly =
  process.argv[1] != null && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(2);
  });
}