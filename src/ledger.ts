import { execa } from 'execa';
import chalk from 'chalk';

export interface Account {
  label: string;
  address: string;
  network: string;
  derivationPath?: string;
}

export interface TokenBalance {
  symbol: string;
  amount: string;
  contractAddress?: string;
}

export interface Balance {
  label: string;
  address: string;
  native: TokenBalance;
  tokens: TokenBalance[];
}

export interface FeeEstimate {
  estimatedFee: string;
  gasLimit: string;
  gasPrice: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  totalCostETH: string;
}

export interface TxHash {
  hash: string;
  network: string;
  explorerUrl?: string;
}

export interface Quote {
  fromToken: string;
  toToken: string;
  fromAmount: string;
  toAmount: string;
  rate: string;
  provider: string;
  estimatedFee: string;
  validUntil: string;
}

const WALLET_CLI = process.env.WALLET_CLI_PATH ?? 'wallet-cli';
const DEMO_MODE = process.env.DEMO_MODE === 'true';

function log(msg: string) {
  console.log(chalk.cyan('[ledger]'), msg);
}

function demoAccounts(network: string): Account[] {
  return [
    {
      label: 'main',
      address: '0x742d35Cc6634C0532925a3b8D4C9C3E1a5c8B2F3',
      network,
      derivationPath: "m/44'/60'/0'/0/0",
    },
    {
      label: 'savings',
      address: '0x8Ba1f109551bD432803012645Ac136ddd64DBA72',
      network,
      derivationPath: "m/44'/60'/0'/0/1",
    },
  ];
}

function demoBalance(label: string): Balance {
  // Demo scenario: heavily ETH-concentrated portfolio (>70%) — triggers CONCENTRATION_RISK
  const balances: Record<string, Balance> = {
    main: {
      label: 'main',
      address: '0x742d35Cc6634C0532925a3b8D4C9C3E1a5c8B2F3',
      native: { symbol: 'ETH', amount: '2.4871' },
      tokens: [
        { symbol: 'USDC', amount: '310.00', contractAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
      ],
    },
    savings: {
      label: 'savings',
      address: '0x8Ba1f109551bD432803012645Ac136ddd64DBA72',
      native: { symbol: 'ETH', amount: '0.0050' },
      tokens: [
        { symbol: 'USDT', amount: '90.00', contractAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7' },
      ],
    },
  };
  return balances[label] ?? balances['main'];
}

function demoDryRun(to: string, amount: string): FeeEstimate {
  return {
    estimatedFee: '0.002341',
    gasLimit: '21000',
    gasPrice: '25.5',
    maxFeePerGas: '30.0',
    maxPriorityFeePerGas: '2.0',
    totalCostETH: '0.002341',
  };
}

function demoSwapQuote(from: string, to: string, amount: string): Quote {
  return {
    fromToken: from,
    toToken: to,
    fromAmount: amount,
    toAmount: to === 'USDC' ? String(Number(amount) * 3420.5) : String(Number(amount) / 3420.5),
    rate: '3420.50',
    provider: 'paraswap',
    estimatedFee: '0.003812',
    validUntil: new Date(Date.now() + 30000).toISOString(),
  };
}

async function runWalletCli(args: string[]): Promise<string> {
  log(`Running: ${WALLET_CLI} ${args.join(' ')}`);
  const result = await execa(WALLET_CLI, args, { reject: true });
  return result.stdout;
}

export async function discoverAccounts(network: string): Promise<Account[]> {
  if (DEMO_MODE) {
    log(`[DEMO] Discovering accounts on ${network}`);
    return demoAccounts(network);
  }

  const raw = await runWalletCli(['account', 'discover', network, '--format', 'json']);
  const parsed = JSON.parse(raw);
  return (parsed.accounts ?? parsed) as Account[];
}

export async function getBalances(label: string): Promise<Balance> {
  if (DEMO_MODE) {
    log(`[DEMO] Getting balances for ${label}`);
    return demoBalance(label);
  }

  const raw = await runWalletCli(['balances', label, '--format', 'json']);
  const parsed = JSON.parse(raw);
  return parsed as Balance;
}

export async function dryRunSend(
  label: string,
  to: string,
  amount: string
): Promise<FeeEstimate> {
  if (DEMO_MODE) {
    log(`[DEMO] Dry-run send: ${amount} from ${label} → ${to}`);
    return demoDryRun(to, amount);
  }

  const raw = await runWalletCli([
    'send',
    label,
    '--to', to,
    '--amount', amount,
    '--dry-run',
    '--format', 'json',
  ]);
  return JSON.parse(raw) as FeeEstimate;
}

export async function sendWithHardwareApproval(
  label: string,
  to: string,
  amount: string
): Promise<TxHash> {
  console.log(chalk.yellow('\n⚠️  HARDWARE CONFIRMATION REQUIRED'));
  console.log(chalk.yellow('   Check your Ledger / Speculos screen to approve or reject.'));
  console.log(chalk.yellow(`   Sending ${amount} from [${label}] → ${to}\n`));

  if (DEMO_MODE) {
    log('[DEMO] Simulating hardware approval prompt (auto-rejecting in demo mode)');
    throw new Error('DEMO_MODE: Hardware signing disabled. Set DEMO_MODE=false and connect a device.');
  }

  // This call BLOCKS until the user physically presses the device button.
  // wallet-cli holds the process open while the tx is pending on the screen.
  const raw = await runWalletCli(['send', label, '--to', to, '--amount', amount]);
  const lines = raw.split('\n');
  const hashLine = lines.find((l) => l.startsWith('txhash:') || l.includes('0x'));
  const hash = hashLine ? hashLine.replace('txhash:', '').trim() : raw.trim();

  console.log(chalk.green(`✅ Transaction signed and broadcast: ${hash}`));
  return {
    hash,
    network: 'ethereum',
    explorerUrl: `https://etherscan.io/tx/${hash}`,
  };
}

export async function getSwapQuote(
  from: string,
  to: string,
  account: string,
  amount: string
): Promise<Quote> {
  if (DEMO_MODE) {
    log(`[DEMO] Swap quote: ${amount} ${from} → ${to} via ${account}`);
    return demoSwapQuote(from, to, amount);
  }

  const raw = await runWalletCli([
    'swap', 'quote',
    '--from', from,
    '--to', to,
    '--account', account,
    '--amount', amount,
    '--format', 'json',
  ]);
  return JSON.parse(raw) as Quote;
}

export async function executeSwap(
  from: string,
  to: string,
  account: string,
  amount: string
): Promise<TxHash> {
  console.log(chalk.yellow('\n⚠️  HARDWARE CONFIRMATION REQUIRED FOR SWAP'));
  console.log(chalk.yellow(`   Swapping ${amount} ${from} → ${to} via [${account}]`));
  console.log(chalk.yellow('   Approve on your Ledger / Speculos device.\n'));

  if (DEMO_MODE) {
    throw new Error('DEMO_MODE: Hardware signing disabled. Set DEMO_MODE=false and connect a device.');
  }

  const raw = await runWalletCli([
    'swap', 'execute',
    '--from', from,
    '--to', to,
    '--account', account,
    '--amount', amount,
  ]);

  const hash = raw.trim();
  console.log(chalk.green(`✅ Swap signed and broadcast: ${hash}`));
  return {
    hash,
    network: 'ethereum',
    explorerUrl: `https://etherscan.io/tx/${hash}`,
  };
}

export async function genuineCheck(): Promise<boolean> {
  if (DEMO_MODE) {
    log('[DEMO] Genuine check: device authenticated (emulated)');
    return true;
  }

  const raw = await runWalletCli(['genuine-check']);
  return raw.toLowerCase().includes('genuine') || raw.toLowerCase().includes('success');
}
