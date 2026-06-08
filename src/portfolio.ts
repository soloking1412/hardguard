import chalk from 'chalk';
import { Account, Balance, getBalances } from './ledger.js';

export interface Allocation {
  token: string;
  amount: number;
  usdValue: number;
  percentage: number;
  isStablecoin: boolean;
}

export interface Portfolio {
  timestamp: string;
  accounts: string[];
  totalUSD: number;
  allocations: Allocation[];
  rawBalances: Balance[];
}

type CoinGeckoId = 'ethereum' | 'bitcoin' | 'wrapped-bitcoin' | 'tether' | 'usd-coin' | 'dai' | 'solana';

const SYMBOL_TO_COINGECKO: Record<string, CoinGeckoId> = {
  ETH: 'ethereum',
  BTC: 'bitcoin',
  WBTC: 'wrapped-bitcoin',
  USDT: 'tether',
  USDC: 'usd-coin',
  DAI: 'dai',
  SOL: 'solana',
};

const STABLECOINS = new Set(['USDT', 'USDC', 'DAI', 'BUSD', 'FRAX', 'LUSD', 'SUSD', 'TUSD']);

const COINGECKO_API = process.env.COINGECKO_API_URL ?? 'https://api.coingecko.com/api/v3';

async function fetchPrices(symbols: string[]): Promise<Record<string, number>> {
  const ids = [...new Set(
    symbols
      .map((s) => SYMBOL_TO_COINGECKO[s.toUpperCase()])
      .filter(Boolean)
  )];

  if (ids.length === 0) return {};

  const url = `${COINGECKO_API}/simple/price?ids=${ids.join(',')}&vs_currencies=usd`;
  console.log(chalk.cyan('[portfolio]'), `Fetching prices from CoinGecko...`);

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    console.warn(chalk.yellow(`[portfolio] CoinGecko request failed: ${res.status} — using fallback prices`));
    return fallbackPrices();
  }

  const data = (await res.json()) as Record<string, { usd: number }>;
  const prices: Record<string, number> = {};

  for (const [symbol] of Object.entries(SYMBOL_TO_COINGECKO)) {
    const geckoId = SYMBOL_TO_COINGECKO[symbol];
    if (geckoId && data[geckoId]) {
      prices[symbol] = data[geckoId].usd;
    }
  }

  return prices;
}

function fallbackPrices(): Record<string, number> {
  return {
    ETH: 3420.0,
    BTC: 98000.0,
    WBTC: 97800.0,
    USDT: 1.0,
    USDC: 1.0,
    DAI: 1.0,
    SOL: 185.0,
  };
}

export async function getPortfolioSnapshot(accounts: Account[]): Promise<Portfolio> {
  const rawBalances: Balance[] = await Promise.all(
    accounts.map((a) => getBalances(a.label))
  );

  const symbolSet = new Set<string>();
  for (const balance of rawBalances) {
    symbolSet.add(balance.native.symbol);
    for (const token of balance.tokens) {
      symbolSet.add(token.symbol);
    }
  }

  const prices = await fetchPrices([...symbolSet]);
  const allocationMap = new Map<string, { amount: number; usdValue: number }>();

  for (const balance of rawBalances) {
    const nativeSymbol = balance.native.symbol;
    const nativeAmount = parseFloat(balance.native.amount);
    const nativePrice = prices[nativeSymbol] ?? 0;
    const existing = allocationMap.get(nativeSymbol) ?? { amount: 0, usdValue: 0 };
    allocationMap.set(nativeSymbol, {
      amount: existing.amount + nativeAmount,
      usdValue: existing.usdValue + nativeAmount * nativePrice,
    });

    for (const token of balance.tokens) {
      const tokenAmount = parseFloat(token.amount);
      const tokenPrice = prices[token.symbol] ?? 0;
      const ex = allocationMap.get(token.symbol) ?? { amount: 0, usdValue: 0 };
      allocationMap.set(token.symbol, {
        amount: ex.amount + tokenAmount,
        usdValue: ex.usdValue + tokenAmount * tokenPrice,
      });
    }
  }

  const totalUSD = [...allocationMap.values()].reduce((sum, v) => sum + v.usdValue, 0);

  const allocations: Allocation[] = [...allocationMap.entries()]
    .map(([token, { amount, usdValue }]) => ({
      token,
      amount,
      usdValue,
      percentage: totalUSD > 0 ? (usdValue / totalUSD) * 100 : 0,
      isStablecoin: STABLECOINS.has(token),
    }))
    .sort((a, b) => b.usdValue - a.usdValue);

  const portfolio: Portfolio = {
    timestamp: new Date().toISOString(),
    accounts: accounts.map((a) => a.label),
    totalUSD,
    allocations,
    rawBalances,
  };

  console.log(chalk.cyan('[portfolio]'), `Portfolio loaded: $${totalUSD.toFixed(2)} across ${allocations.length} assets`);
  return portfolio;
}

export function formatPortfolio(portfolio: Portfolio): string {
  const lines: string[] = [
    `\n${chalk.bold('━━ Portfolio Snapshot ━━')} ${chalk.gray(portfolio.timestamp)}`,
    `${chalk.bold('Total Value:')} ${chalk.green('$' + portfolio.totalUSD.toFixed(2))}`,
    '',
    chalk.bold('Allocations:'),
  ];

  for (const a of portfolio.allocations) {
    const bar = '█'.repeat(Math.round(a.percentage / 5));
    const stableTag = a.isStablecoin ? chalk.gray(' [stable]') : '';
    lines.push(
      `  ${a.token.padEnd(6)} ${chalk.yellow('$' + a.usdValue.toFixed(2)).padEnd(14)} ` +
      `${chalk.cyan(a.percentage.toFixed(1) + '%').padEnd(10)} ${chalk.green(bar)}${stableTag}`
    );
  }

  return lines.join('\n');
}
