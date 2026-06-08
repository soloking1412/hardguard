/**
 * HardGuard validation script — exercises the full pipeline
 * WITHOUT needing an ANTHROPIC_API_KEY or a live device.
 *
 * Run: npx tsx src/validate.ts
 */

import 'dotenv/config';
import chalk from 'chalk';

import { discoverAccounts, getBalances, dryRunSend, getSwapQuote } from './ledger.js';
import { getPortfolioSnapshot, formatPortfolio } from './portfolio.js';
import { scorePortfolio, formatRiskReport } from './risk.js';
import { proposeRebalance, formatProposals } from './rebalance.js';

// Force demo mode for validation
process.env.DEMO_MODE = 'true';

async function validate(): Promise<void> {
  console.log(chalk.bold.green(`
  ╔══════════════════════════════════════════════╗
  ║   HardGuard — Pipeline Validation (no key)  ║
  ╚══════════════════════════════════════════════╝
  `));

  let pass = 0;
  let fail = 0;

  async function check(label: string, fn: () => Promise<void>) {
    process.stdout.write(`  ${label.padEnd(50, '.')}`);
    try {
      await fn();
      console.log(chalk.green(' PASS'));
      pass++;
    } catch (e) {
      console.log(chalk.red(' FAIL'));
      console.error(chalk.red(`    ↳ ${e instanceof Error ? e.message : String(e)}`));
      fail++;
    }
  }

  // ── ledger.ts ─────────────────────────────────────────────────────────────
  await check('discoverAccounts returns accounts array', async () => {
    const accounts = await discoverAccounts('ethereum');
    if (!Array.isArray(accounts) || accounts.length === 0) throw new Error('Empty accounts');
    if (!accounts[0].address?.startsWith('0x')) throw new Error('Bad address');
  });

  await check('getBalances returns native + tokens', async () => {
    const bal = await getBalances('main');
    if (!bal.native?.symbol) throw new Error('Missing native symbol');
    if (!Array.isArray(bal.tokens)) throw new Error('tokens is not array');
  });

  await check('dryRunSend returns fee estimate', async () => {
    const fee = await dryRunSend('main', '0xDEF1C0ded9bec7F1a1670819833240f027b25EfF', '0.001 ETH');
    if (!fee.estimatedFee) throw new Error('Missing estimatedFee');
    if (!fee.gasLimit) throw new Error('Missing gasLimit');
  });

  await check('getSwapQuote returns rate + amounts', async () => {
    const q = await getSwapQuote('ETH', 'USDC', 'main', '0.5');
    if (!q.rate) throw new Error('Missing rate');
    if (!q.fromAmount) throw new Error('Missing fromAmount');
  });

  // ── portfolio.ts ──────────────────────────────────────────────────────────
  const accounts = await discoverAccounts('ethereum');
  let portfolio = await getPortfolioSnapshot(accounts);

  await check('getPortfolioSnapshot enriches with USD values', async () => {
    portfolio = await getPortfolioSnapshot(accounts);
    if (portfolio.totalUSD <= 0) throw new Error('totalUSD is 0');
    if (portfolio.allocations.length === 0) throw new Error('No allocations');
    const eth = portfolio.allocations.find((a) => a.token === 'ETH');
    if (!eth) throw new Error('ETH allocation missing');
    if (eth.percentage <= 0) throw new Error('ETH percentage is 0');
  });

  await check('formatPortfolio returns non-empty string', async () => {
    const out = formatPortfolio(portfolio);
    if (!out.includes('Portfolio Snapshot')) throw new Error('Missing header');
    if (!out.includes('ETH')) throw new Error('ETH not in output');
  });

  // ── risk.ts ───────────────────────────────────────────────────────────────
  let riskReport = scorePortfolio(portfolio);

  await check('scorePortfolio returns risk report with flags', () => {
    riskReport = scorePortfolio(portfolio);
    if (!['LOW', 'MEDIUM', 'HIGH'].includes(riskReport.overallRisk)) throw new Error('Bad risk level');
    if (typeof riskReport.score !== 'number') throw new Error('Score not a number');
    return Promise.resolve();
  });

  await check('HIGH concentration risk detected (demo data has 82% ETH)', () => {
    const hasConc = riskReport.flags.some((f) => f.rule === 'CONCENTRATION_RISK');
    if (!hasConc) throw new Error('CONCENTRATION_RISK flag missing');
    return Promise.resolve();
  });

  await check('formatRiskReport returns styled output', () => {
    const out = formatRiskReport(riskReport);
    if (!out.includes('Risk Report')) throw new Error('Missing header');
    return Promise.resolve();
  });

  // ── rebalance.ts ──────────────────────────────────────────────────────────
  await check('proposeRebalance returns proposals for HIGH risk', () => {
    const proposals = proposeRebalance(portfolio, riskReport);
    if (proposals.length === 0) throw new Error('No proposals generated');
    const swap = proposals.find((p) => p.action === 'SWAP');
    if (!swap) throw new Error('No SWAP proposal');
    if (!swap.from || !swap.to) throw new Error('Swap missing from/to');
    return Promise.resolve();
  });

  await check('formatProposals returns readable output', () => {
    const proposals = proposeRebalance(portfolio, riskReport);
    const out = formatProposals(proposals);
    if (!out.includes('Rebalancing Proposals')) throw new Error('Missing header');
    return Promise.resolve();
  });

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('\n' + '─'.repeat(60));
  console.log(chalk.bold(`  Results: ${chalk.green(pass + ' passed')}  ${fail > 0 ? chalk.red(fail + ' failed') : chalk.green('0 failed')}`));

  if (fail === 0) {
    console.log(chalk.bold.green('\n  ✅ All systems nominal — HardGuard pipeline is ready.\n'));
    console.log(chalk.gray('  Next steps:'));
    console.log(chalk.gray('  1. Copy .env.example → .env and set ANTHROPIC_API_KEY'));
    console.log(chalk.gray('  2. Start Speculos (see speculos/setup.md)'));
    console.log(chalk.gray('  3. Run: npx tsx src/agent.ts\n'));
  } else {
    console.log(chalk.bold.red('\n  ❌ Some checks failed — see errors above.\n'));
    process.exit(1);
  }

  // Print the live formatted output as proof
  console.log(formatPortfolio(portfolio));
  console.log(formatRiskReport(riskReport));
  const proposals = proposeRebalance(portfolio, riskReport);
  console.log(formatProposals(proposals));
}

validate().catch((err) => {
  console.error(chalk.red('[fatal]'), err instanceof Error ? err.message : err);
  process.exit(1);
});
