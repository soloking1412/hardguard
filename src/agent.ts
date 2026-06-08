import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import chalk from 'chalk';

import { discoverAccounts, dryRunSend, sendWithHardwareApproval, getSwapQuote, executeSwap, genuineCheck } from './ledger.js';
import { getPortfolioSnapshot, formatPortfolio, Portfolio } from './portfolio.js';
import { scorePortfolio, formatRiskReport, RiskReport } from './risk.js';
import { proposeRebalance, formatProposals } from './rebalance.js';

// ─── Types ────────────────────────────────────────────────────────────────────

interface AgentState {
  portfolio: Portfolio | null;
  riskReport: RiskReport | null;
  cycleCount: number;
  lastHighRiskAt: string | null;
}

// ─── Claude Tool Definitions ──────────────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: 'get_portfolio',
    description:
      'Fetches the live portfolio snapshot: all balances and USD valuations across every discovered account. READ-ONLY — no signing required.',
    input_schema: {
      type: 'object' as const,
      properties: {
        network: {
          type: 'string',
          description: 'Blockchain network to query (e.g. "ethereum")',
          default: 'ethereum',
        },
      },
      required: [],
    },
  },
  {
    name: 'score_risk',
    description:
      'Runs the rule-based risk engine on the current portfolio and returns a structured risk report with flags and overall risk level. READ-ONLY.',
    input_schema: {
      type: 'object' as const,
      properties: {},
      required: [],
    },
  },
  {
    name: 'get_swap_quote',
    description:
      'Gets a swap price quote (no commitment, no signing). Returns rate, estimated output, and fee. READ-ONLY.',
    input_schema: {
      type: 'object' as const,
      properties: {
        from: { type: 'string', description: 'Token symbol to swap from (e.g. "ETH")' },
        to: { type: 'string', description: 'Token symbol to swap to (e.g. "USDC")' },
        account: { type: 'string', description: 'Account label to use' },
        amount: { type: 'string', description: 'Amount to swap (e.g. "0.5")' },
      },
      required: ['from', 'to', 'account', 'amount'],
    },
  },
  {
    name: 'dry_run_send',
    description:
      'Simulates a send transaction to estimate gas fees WITHOUT signing or broadcasting. Safe to call freely. READ-ONLY.',
    input_schema: {
      type: 'object' as const,
      properties: {
        label: { type: 'string', description: 'Account label to send from' },
        to: { type: 'string', description: 'Destination Ethereum address' },
        amount: { type: 'string', description: 'Amount and token (e.g. "0.1 ETH")' },
      },
      required: ['label', 'to', 'amount'],
    },
  },
  {
    name: 'execute_send',
    description:
      '⚠️  SIGN MODE — Submits a real transaction. This call BLOCKS until the user physically approves or rejects on their Ledger device. The hardware is the absolute gate — neither the agent nor chat approval can bypass it.',
    input_schema: {
      type: 'object' as const,
      properties: {
        label: { type: 'string', description: 'Account label to send from' },
        to: { type: 'string', description: 'Destination Ethereum address' },
        amount: { type: 'string', description: 'Amount and token (e.g. "0.1 ETH")' },
      },
      required: ['label', 'to', 'amount'],
    },
  },
  {
    name: 'execute_swap',
    description:
      '⚠️  SIGN MODE — Executes a real token swap. BLOCKS until the user approves on the Ledger device screen. Hardware confirmation is mandatory and cannot be skipped.',
    input_schema: {
      type: 'object' as const,
      properties: {
        from: { type: 'string', description: 'Token to swap from' },
        to: { type: 'string', description: 'Token to swap to' },
        account: { type: 'string', description: 'Account label' },
        amount: { type: 'string', description: 'Amount to swap' },
      },
      required: ['from', 'to', 'account', 'amount'],
    },
  },
];

// ─── Tool Executor ────────────────────────────────────────────────────────────

async function executeTool(
  name: string,
  input: Record<string, string>,
  state: AgentState
): Promise<string> {
  try {
    switch (name) {
      case 'get_portfolio': {
        const network = input.network ?? 'ethereum';
        const accounts = await discoverAccounts(network);
        state.portfolio = await getPortfolioSnapshot(accounts);
        return JSON.stringify(state.portfolio, null, 2);
      }

      case 'score_risk': {
        if (!state.portfolio) {
          return JSON.stringify({ error: 'No portfolio loaded. Call get_portfolio first.' });
        }
        state.riskReport = scorePortfolio(state.portfolio);
        return JSON.stringify(state.riskReport, null, 2);
      }

      case 'get_swap_quote': {
        const quote = await getSwapQuote(input.from, input.to, input.account, input.amount);
        return JSON.stringify(quote, null, 2);
      }

      case 'dry_run_send': {
        const estimate = await dryRunSend(input.label, input.to, input.amount);
        return JSON.stringify(estimate, null, 2);
      }

      case 'execute_send': {
        console.log(chalk.bgRed.white.bold('\n  🔐 HARDWARE GATE — WAITING FOR LEDGER APPROVAL  \n'));
        const txHash = await sendWithHardwareApproval(input.label, input.to, input.amount);
        return JSON.stringify(txHash, null, 2);
      }

      case 'execute_swap': {
        console.log(chalk.bgRed.white.bold('\n  🔐 HARDWARE GATE — WAITING FOR LEDGER APPROVAL  \n'));
        const txHash = await executeSwap(input.from, input.to, input.account, input.amount);
        return JSON.stringify(txHash, null, 2);
      }

      default:
        return JSON.stringify({ error: `Unknown tool: ${name}` });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(chalk.red(`[tool:${name}] Error: ${msg}`));
    return JSON.stringify({ error: msg });
  }
}

// ─── Agent Loop ───────────────────────────────────────────────────────────────

async function runAgentCycle(client: Anthropic, state: AgentState): Promise<void> {
  state.cycleCount++;
  console.log(chalk.bold.blue(`\n${'═'.repeat(60)}`));
  console.log(chalk.bold.blue(`  HardGuard Cycle #${state.cycleCount} — ${new Date().toLocaleTimeString()}`));
  console.log(chalk.bold.blue(`${'═'.repeat(60)}\n`));

  // Trigger a portfolio fetch + risk analysis before handing off to Claude
  const accounts = await discoverAccounts('ethereum');
  state.portfolio = await getPortfolioSnapshot(accounts);
  state.riskReport = scorePortfolio(state.portfolio);

  console.log(formatPortfolio(state.portfolio));
  console.log(formatRiskReport(state.riskReport));

  const proposals = proposeRebalance(state.portfolio, state.riskReport);
  console.log(formatProposals(proposals));

  // Only engage Claude when risk is MEDIUM or HIGH to save tokens in demo
  const shouldEngage =
    state.riskReport.overallRisk !== 'LOW' ||
    process.env.DEMO_MODE === 'true' ||
    process.argv.includes('--demo');

  if (!shouldEngage) {
    console.log(chalk.green('\n✓ Risk LOW — agent standing by. No action needed.\n'));
    return;
  }

  if (state.riskReport.overallRisk === 'HIGH') {
    state.lastHighRiskAt = new Date().toISOString();
  }

  const userPrompt =
    `Portfolio snapshot and risk report are ready in your tool context. ` +
    `Overall risk: ${state.riskReport.overallRisk} (score: ${state.riskReport.score}/100). ` +
    `There are ${proposals.length} rebalancing proposals. ` +
    `Please analyze the portfolio, confirm the risk flags, and if warranted: ` +
    `(1) fetch a swap quote for the highest-priority proposal, ` +
    `(2) run a dry-run send to estimate fees, ` +
    `(3) summarize your recommendation. ` +
    `Do NOT call execute_send or execute_swap unless the user has explicitly requested it in this session.`;

  console.log(chalk.magenta('\n[agent] Engaging Claude for analysis...\n'));

  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: userPrompt },
  ];

  // Agentic tool-use loop
  let continueLoop = true;
  while (continueLoop) {
    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 2048,
      system: `You are HardGuard, an autonomous DeFi portfolio risk management agent.
Your job is to continuously monitor portfolio health and propose rebalancing trades.

CRITICAL RULES:
1. You can call get_portfolio, score_risk, get_swap_quote, and dry_run_send FREELY — these are READ-ONLY.
2. You MUST NOT call execute_send or execute_swap unless the user has explicitly asked you to execute a transaction in the current conversation.
3. If you decide a transaction is warranted, you MUST call dry_run_send or get_swap_quote first so the user sees the estimated fees.
4. When you do call execute_send or execute_swap, it physically BLOCKS until the user approves on their Ledger hardware device. The hardware is the final gate — not you, not a chat message, only the physical button press.
5. Always explain your reasoning before proposing any transaction.
6. Be concise — this output goes to a terminal, not a chat UI.`,
      tools: TOOLS,
      messages,
    });

    // Print any text blocks Claude returns
    for (const block of response.content) {
      if (block.type === 'text' && block.text.trim()) {
        console.log(chalk.magenta('\n[Claude]'), block.text.trim());
      }
    }

    if (response.stop_reason === 'tool_use') {
      // Process all tool calls in this turn
      const toolUseBlocks = response.content.filter((b) => b.type === 'tool_use') as Anthropic.ToolUseBlock[];
      const toolResults: Anthropic.ToolResultBlockParam[] = [];

      for (const toolUse of toolUseBlocks) {
        console.log(chalk.cyan(`\n[tool] → ${toolUse.name}`), chalk.gray(JSON.stringify(toolUse.input)));
        const result = await executeTool(toolUse.name, toolUse.input as Record<string, string>, state);
        console.log(chalk.cyan(`[tool] ← ${toolUse.name}`), chalk.gray(result.slice(0, 200) + (result.length > 200 ? '…' : '')));

        toolResults.push({
          type: 'tool_result',
          tool_use_id: toolUse.id,
          content: result,
        });
      }

      // Feed tool results back into the conversation
      messages.push({ role: 'assistant', content: response.content });
      messages.push({ role: 'user', content: toolResults });
    } else {
      // Claude said end_turn or something else — stop the loop
      continueLoop = false;
    }
  }
}

// ─── Entry Point ──────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(chalk.bold.green(`
  ╔══════════════════════════════════════════════╗
  ║        HardGuard — AI DeFi Monitor           ║
  ║   Hardware-Enforced Transaction Guardrails   ║
  ╚══════════════════════════════════════════════╝
  `));

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error(chalk.red('ERROR: ANTHROPIC_API_KEY not set. Copy .env.example → .env and add your key.'));
    process.exit(1);
  }

  const client = new Anthropic({ apiKey });
  const demoMode = process.env.DEMO_MODE === 'true' || process.argv.includes('--demo');

  if (demoMode) {
    console.log(chalk.yellow('  Running in DEMO MODE — live wallet-cli commands are mocked.\n'));
  }

  // Genuine check — verifies device/emulator is reachable
  console.log(chalk.cyan('[startup] Running genuine-check...'));
  const genuine = await genuineCheck();
  if (genuine) {
    console.log(chalk.green('[startup] ✓ Device/emulator authenticated\n'));
  } else {
    console.warn(chalk.yellow('[startup] ⚠ Genuine check inconclusive — continuing anyway\n'));
  }

  const state: AgentState = {
    portfolio: null,
    riskReport: null,
    cycleCount: 0,
    lastHighRiskAt: null,
  };

  const intervalMs = parseInt(process.env.AGENT_LOOP_INTERVAL_MS ?? '60000', 10);

  // Single run in demo/test mode; loop in production
  if (demoMode || process.argv.includes('--once')) {
    await runAgentCycle(client, state);
    console.log(chalk.green('\n[agent] Cycle complete. Exiting (--demo / --once mode).\n'));
    return;
  }

  // Continuous monitoring loop
  console.log(chalk.blue(`[agent] Starting monitoring loop (interval: ${intervalMs / 1000}s). Press Ctrl+C to stop.\n`));
  await runAgentCycle(client, state);

  setInterval(async () => {
    try {
      await runAgentCycle(client, state);
    } catch (err) {
      console.error(chalk.red('[agent] Cycle error:'), err instanceof Error ? err.message : err);
    }
  }, intervalMs);
}

main().catch((err) => {
  console.error(chalk.red('[fatal]'), err instanceof Error ? err.message : err);
  process.exit(1);
});
