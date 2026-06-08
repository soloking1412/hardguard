import chalk from 'chalk';
import { Portfolio } from './portfolio.js';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface RiskFlag {
  rule: string;
  level: RiskLevel;
  message: string;
  affectedToken?: string;
  value?: number;
}

export interface RiskReport {
  overallRisk: RiskLevel;
  score: number;
  flags: RiskFlag[];
  timestamp: string;
}

const CONCENTRATION_THRESHOLD = parseFloat(process.env.CONCENTRATION_RISK_THRESHOLD ?? '0.70');
const STABLECOIN_MIN_RATIO = parseFloat(process.env.STABLECOIN_MIN_RATIO ?? '0.05');
const GAS_RESERVE_MIN_ETH = parseFloat(process.env.GAS_RESERVE_MIN_ETH ?? '0.01');
const LARGE_POSITION_USD = parseFloat(process.env.LARGE_POSITION_USD ?? '10000');

const RISK_WEIGHTS: Record<RiskLevel, number> = {
  LOW: 0,
  MEDIUM: 30,
  HIGH: 70,
};

export function scorePortfolio(portfolio: Portfolio): RiskReport {
  const flags: RiskFlag[] = [];

  // Rule 1: Concentration risk — any single asset > threshold of portfolio
  for (const alloc of portfolio.allocations) {
    if (!alloc.isStablecoin && alloc.percentage / 100 > CONCENTRATION_THRESHOLD) {
      flags.push({
        rule: 'CONCENTRATION_RISK',
        level: 'HIGH',
        message: `${alloc.token} is ${alloc.percentage.toFixed(1)}% of portfolio (threshold: ${(CONCENTRATION_THRESHOLD * 100).toFixed(0)}%)`,
        affectedToken: alloc.token,
        value: alloc.percentage / 100,
      });
    }
  }

  // Rule 2: Stablecoin ratio check
  const totalStable = portfolio.allocations
    .filter((a) => a.isStablecoin)
    .reduce((sum, a) => sum + a.usdValue, 0);
  const stableRatio = portfolio.totalUSD > 0 ? totalStable / portfolio.totalUSD : 0;

  if (stableRatio < STABLECOIN_MIN_RATIO && portfolio.totalUSD > 100) {
    flags.push({
      rule: 'LOW_STABLECOIN_RATIO',
      level: 'MEDIUM',
      message: `Only ${(stableRatio * 100).toFixed(1)}% in stablecoins (minimum: ${(STABLECOIN_MIN_RATIO * 100).toFixed(0)}%). Portfolio lacks downside buffer.`,
      value: stableRatio,
    });
  }

  // Rule 3: Gas reserve — ETH balance < minimum
  const ethAlloc = portfolio.allocations.find((a) => a.token === 'ETH');
  const ethAmount = ethAlloc?.amount ?? 0;

  if (ethAmount < GAS_RESERVE_MIN_ETH) {
    flags.push({
      rule: 'INSUFFICIENT_GAS_RESERVE',
      level: 'MEDIUM',
      message: `ETH balance (${ethAmount.toFixed(4)} ETH) below gas reserve minimum (${GAS_RESERVE_MIN_ETH} ETH). Transactions will fail.`,
      affectedToken: 'ETH',
      value: ethAmount,
    });
  }

  // Rule 4: Large single position flag for review
  for (const alloc of portfolio.allocations) {
    if (alloc.usdValue > LARGE_POSITION_USD) {
      flags.push({
        rule: 'LARGE_POSITION',
        level: 'LOW',
        message: `${alloc.token} position ($${alloc.usdValue.toFixed(2)}) exceeds $${LARGE_POSITION_USD.toLocaleString()} — flagged for review.`,
        affectedToken: alloc.token,
        value: alloc.usdValue,
      });
    }
  }

  // Compute overall score (0-100, higher = riskier)
  const score = Math.min(
    100,
    flags.reduce((sum, f) => sum + RISK_WEIGHTS[f.level], 0)
  );

  const overallRisk: RiskLevel =
    score >= 70 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW';

  return {
    overallRisk,
    score,
    flags,
    timestamp: new Date().toISOString(),
  };
}

export function formatRiskReport(report: RiskReport): string {
  const levelColor: Record<RiskLevel, (s: string) => string> = {
    LOW: chalk.green,
    MEDIUM: chalk.yellow,
    HIGH: chalk.red,
  };

  const lines: string[] = [
    `\n${chalk.bold('━━ Risk Report ━━')} ${chalk.gray(report.timestamp)}`,
    `${chalk.bold('Overall Risk:')} ${levelColor[report.overallRisk](report.overallRisk)}  ${chalk.bold('Score:')} ${report.score}/100`,
    '',
  ];

  if (report.flags.length === 0) {
    lines.push(chalk.green('  ✓ No risk flags detected.'));
  } else {
    for (const flag of report.flags) {
      const icon = flag.level === 'HIGH' ? '🔴' : flag.level === 'MEDIUM' ? '🟡' : '🔵';
      lines.push(`  ${icon} [${flag.rule}] ${flag.message}`);
    }
  }

  return lines.join('\n');
}
