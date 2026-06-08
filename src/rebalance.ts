import chalk from 'chalk';
import { Portfolio } from './portfolio.js';
import { RiskReport } from './risk.js';

export type ProposalAction = 'SWAP' | 'BUY_ETH' | 'SELL' | 'HOLD';

export interface Proposal {
  id: string;
  action: ProposalAction;
  from: string;
  to: string;
  amount: string;
  amountUSD: number;
  reason: string;
  urgency: 'HIGH' | 'MEDIUM' | 'LOW';
}

let proposalCounter = 0;

function nextId(): string {
  return `P${String(++proposalCounter).padStart(3, '0')}`;
}

export function proposeRebalance(
  portfolio: Portfolio,
  riskReport: RiskReport
): Proposal[] {
  const proposals: Proposal[] = [];

  for (const flag of riskReport.flags) {
    switch (flag.rule) {

      case 'CONCENTRATION_RISK': {
        const token = flag.affectedToken!;
        const alloc = portfolio.allocations.find((a) => a.token === token);
        if (!alloc) break;

        // How much USD to shed to get below threshold (target: 60%)
        const targetPct = 0.60;
        const excessUSD = alloc.usdValue - portfolio.totalUSD * targetPct;
        const excessAmount = (excessUSD / alloc.usdValue) * alloc.amount;

        // Swap into USDC if the token is not USDC, otherwise into ETH
        const targetToken = token === 'USDC' ? 'ETH' : 'USDC';

        proposals.push({
          id: nextId(),
          action: 'SWAP',
          from: token,
          to: targetToken,
          amount: excessAmount.toFixed(6),
          amountUSD: excessUSD,
          reason: `${token} concentration at ${alloc.percentage.toFixed(1)}% — reducing to 60% by swapping $${excessUSD.toFixed(2)} to ${targetToken}`,
          urgency: 'HIGH',
        });
        break;
      }

      case 'LOW_STABLECOIN_RATIO': {
        // Find the largest non-stable asset to partially convert
        const topVolatile = portfolio.allocations
          .filter((a) => !a.isStablecoin)
          .sort((a, b) => b.usdValue - a.usdValue)[0];

        if (!topVolatile) break;

        const targetUSD = portfolio.totalUSD * 0.10; // swap 10% of portfolio into stables
        const proportion = Math.min(targetUSD / topVolatile.usdValue, 1);
        const swapAmount = proportion * topVolatile.amount;

        proposals.push({
          id: nextId(),
          action: 'SWAP',
          from: topVolatile.token,
          to: 'USDC',
          amount: swapAmount.toFixed(6),
          amountUSD: targetUSD,
          reason: `Low stablecoin ratio (${((flag.value ?? 0) * 100).toFixed(1)}%) — converting 10% of ${topVolatile.token} to USDC as downside buffer`,
          urgency: 'MEDIUM',
        });
        break;
      }

      case 'INSUFFICIENT_GAS_RESERVE': {
        // Sell a small amount of the top stablecoin (or top volatile) to buy ETH
        const topStable = portfolio.allocations.find((a) => a.isStablecoin);
        const source = topStable ?? portfolio.allocations[0];

        if (!source || source.token === 'ETH') break;

        const targetETH = 0.05;
        const ethPriceApprox = 3420; // rough estimate; actual quote will refine this
        const usdNeeded = targetETH * ethPriceApprox;
        const proportion = Math.min(usdNeeded / source.usdValue, 1);
        const swapAmount = proportion * source.amount;

        proposals.push({
          id: nextId(),
          action: 'BUY_ETH',
          from: source.token,
          to: 'ETH',
          amount: swapAmount.toFixed(6),
          amountUSD: usdNeeded,
          reason: `ETH balance (${flag.value?.toFixed(4)} ETH) below gas reserve — buying ~0.05 ETH from ${source.token}`,
          urgency: 'MEDIUM',
        });
        break;
      }

      case 'LARGE_POSITION': {
        // Only flag, no forced action — just note for review
        proposals.push({
          id: nextId(),
          action: 'HOLD',
          from: flag.affectedToken!,
          to: '',
          amount: '0',
          amountUSD: flag.value ?? 0,
          reason: `Large ${flag.affectedToken} position ($${(flag.value ?? 0).toFixed(2)}) — flagged for manual review, no auto-action`,
          urgency: 'LOW',
        });
        break;
      }
    }
  }

  return proposals;
}

export function formatProposals(proposals: Proposal[]): string {
  if (proposals.length === 0) {
    return chalk.green('\n  ✓ No rebalancing needed — portfolio looks healthy.');
  }

  const lines = [`\n${chalk.bold('━━ Rebalancing Proposals ━━')}`];

  for (const p of proposals) {
    const urgencyColor = p.urgency === 'HIGH' ? chalk.red : p.urgency === 'MEDIUM' ? chalk.yellow : chalk.cyan;
    lines.push(
      `\n  ${chalk.bold(p.id)} [${urgencyColor(p.urgency)}] ${chalk.bold(p.action)}` +
      (p.action !== 'HOLD' ? ` ${p.from} → ${p.to}` : ` ${p.from}`) +
      `\n  Amount: ${p.amount} ${p.from} (~$${p.amountUSD.toFixed(2)})` +
      `\n  Reason: ${chalk.gray(p.reason)}`
    );
  }

  return lines.join('\n');
}
