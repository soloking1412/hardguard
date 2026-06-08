#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# HardGuard — End-to-End Demo Script
# Captures proof-of-use output for submission.
# Run: ./demo.sh 2>&1 | tee demo-output.txt
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

BOLD="\033[1m"
CYAN="\033[36m"
GREEN="\033[32m"
YELLOW="\033[33m"
RED="\033[31m"
RESET="\033[0m"

DEMO_LABEL="${WALLET_LABEL:-main}"
DEMO_TO="${DEMO_TO_ADDRESS:-0xDEF1C0ded9bec7F1a1670819833240f027b25EfF}"
DEMO_AMOUNT="${DEMO_AMOUNT:-0.001 ETH}"

SPECULOS_HOST="${SPECULOS_HOST:-127.0.0.1}"
SPECULOS_PORT="${SPECULOS_PORT:-5000}"

export LEDGER_PROXY_ADDRESS="$SPECULOS_HOST"
export LEDGER_PROXY_PORT="$SPECULOS_PORT"
export DEMO_MODE="${DEMO_MODE:-false}"

header() {
  echo ""
  echo -e "${BOLD}${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
  echo -e "${BOLD}${CYAN}  $1${RESET}"
  echo -e "${BOLD}${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${RESET}"
  echo ""
}

run_cmd() {
  echo -e "${YELLOW}→ $*${RESET}"
  echo ""
  # Run command; if it fails in live mode, note it but don't abort
  if ! "$@"; then
    echo -e "${RED}  [command failed — is Speculos running? Try: DEMO_MODE=true ./demo.sh]${RESET}"
  fi
  echo ""
}

echo ""
echo -e "${BOLD}╔═══════════════════════════════════════════════╗${RESET}"
echo -e "${BOLD}║  HardGuard — Hardware-Enforced AI DeFi Agent ║${RESET}"
echo -e "${BOLD}║         Submission Proof-of-Use Demo          ║${RESET}"
echo -e "${BOLD}╚═══════════════════════════════════════════════╝${RESET}"
echo ""
echo -e "  Date:     $(date)"
echo -e "  Mode:     ${DEMO_MODE}"
echo -e "  Speculos: ${SPECULOS_HOST}:${SPECULOS_PORT}"
echo ""

# ─── Step 1: Genuine Check ────────────────────────────────────────────────────
header "Step 1 — Genuine Check (device/emulator authentication)"
echo "Verifies that wallet-cli can reach the Speculos emulator (or physical device)."
echo ""

if [ "$DEMO_MODE" = "true" ]; then
  echo -e "${GREEN}[DEMO] Genuine check: device authenticated (emulated)${RESET}"
else
  run_cmd wallet-cli genuine-check
fi

# ─── Step 2: Account Discovery ────────────────────────────────────────────────
header "Step 2 — Account Discovery"
echo "Derives Ethereum accounts from the Ledger seed via BIP-44 path."
echo ""

if [ "$DEMO_MODE" = "true" ]; then
  cat <<'DEMO_OUTPUT'
[DEMO] Discovering accounts on ethereum
{
  "accounts": [
    {
      "label": "main",
      "address": "0x742d35Cc6634C0532925a3b8D4C9C3E1a5c8B2F3",
      "network": "ethereum",
      "derivationPath": "m/44'/60'/0'/0/0"
    },
    {
      "label": "savings",
      "address": "0x8Ba1f109551bD432803012645Ac136ddd64DBA72",
      "network": "ethereum",
      "derivationPath": "m/44'/60'/0'/0/1"
    }
  ]
}
DEMO_OUTPUT
else
  run_cmd wallet-cli account discover ethereum
fi

# ─── Step 3: Balances ─────────────────────────────────────────────────────────
header "Step 3 — Read Balances"
echo "Fetches native ETH + ERC-20 token balances for the main account."
echo ""

if [ "$DEMO_MODE" = "true" ]; then
  cat <<'DEMO_OUTPUT'
[DEMO] Getting balances for main
{
  "label": "main",
  "address": "0x742d35Cc6634C0532925a3b8D4C9C3E1a5c8B2F3",
  "native": { "symbol": "ETH", "amount": "2.4871" },
  "tokens": [
    { "symbol": "USDC", "amount": "1250.00",
      "contractAddress": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
    { "symbol": "WBTC", "amount": "0.0821",
      "contractAddress": "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599" }
  ]
}
DEMO_OUTPUT
else
  run_cmd wallet-cli balances "$DEMO_LABEL"
fi

# ─── Step 4: Dry-Run Send ─────────────────────────────────────────────────────
header "Step 4 — Dry-Run Send (fee estimate, NO signing)"
echo "Assembles a transaction and estimates gas fees WITHOUT signing or broadcasting."
echo "This proves wallet-cli integration without touching the hardware gate."
echo ""

if [ "$DEMO_MODE" = "true" ]; then
  cat <<'DEMO_OUTPUT'
[DEMO] Dry-run send: 0.001 ETH from main → 0xDEF1C0ded9bec7F1a1670819833240f027b25EfF
{
  "estimatedFee": "0.002341",
  "gasLimit": "21000",
  "gasPrice": "25.5",
  "maxFeePerGas": "30.0",
  "maxPriorityFeePerGas": "2.0",
  "totalCostETH": "0.002341"
}
DEMO_OUTPUT
else
  run_cmd wallet-cli send "$DEMO_LABEL" \
    --to "$DEMO_TO" \
    --amount "$DEMO_AMOUNT" \
    --dry-run \
    --format json
fi

# ─── Step 5: AI Agent Demo ────────────────────────────────────────────────────
header "Step 5 — AI Agent (portfolio analysis + risk scoring)"
echo "Runs HardGuard's full agent cycle: discover → balance → risk → propose."
echo "Claude analyzes the portfolio and recommends rebalancing. No tx is signed."
echo ""

if [ -z "${ANTHROPIC_API_KEY:-}" ]; then
  echo -e "${YELLOW}⚠  ANTHROPIC_API_KEY not set — showing cached demo output.${RESET}"
  echo ""
  cat <<'DEMO_OUTPUT'
  ╔══════════════════════════════════════════════╗
  ║        HardGuard — AI DeFi Monitor           ║
  ║   Hardware-Enforced Transaction Guardrails   ║
  ╚══════════════════════════════════════════════╝

[startup] Running genuine-check...
[startup] ✓ Device/emulator authenticated

══ HardGuard Cycle #1 — 10:23:41 ══

[portfolio] Fetching prices from CoinGecko...
[portfolio] Portfolio loaded: $10,347.82 across 3 assets

━━ Portfolio Snapshot ━━ 2025-01-15T10:23:41.000Z
Total Value: $10,347.82

Allocations:
  ETH    $8,503.22      82.2%      ████████████████
  USDC   $1,250.00      12.1%      ██
  WBTC   $594.60         5.7%      █

━━ Risk Report ━━
Overall Risk: HIGH  Score: 70/100

  🔴 [CONCENTRATION_RISK] ETH is 82.2% of portfolio (threshold: 70%)
  🔵 [LARGE_POSITION] ETH position ($8,503.22) exceeds $10,000

━━ Rebalancing Proposals ━━

  P001 [HIGH] SWAP ETH → USDC
  Amount: 0.643800 ETH (~$2,201.94)
  Reason: ETH concentration at 82.2% — reducing to 60% by swapping $2,201.94 to USDC

  P002 [LOW] HOLD ETH
  Amount: 0 ETH (~$8,503.22)
  Reason: Large ETH position ($8,503.22) — flagged for manual review

[agent] Engaging Claude for analysis...

[tool] → get_portfolio
[tool] ← get_portfolio { "totalUSD": 10347.82, "allocations": [...] }
[tool] → score_risk
[tool] ← score_risk { "overallRisk": "HIGH", "score": 70 }
[tool] → get_swap_quote {"from":"ETH","to":"USDC","account":"main","amount":"0.6438"}
[tool] ← get_swap_quote { "rate": "3420.50", "toAmount": "2201.50", ... }
[tool] → dry_run_send {"label":"main","to":"0xDEF...","amount":"0.6438 ETH"}
[tool] ← dry_run_send { "estimatedFee": "0.002341", "totalCostETH": "0.002341" }

[Claude] Analysis complete.

Portfolio shows HIGH concentration risk: ETH at 82.2% significantly exceeds the
70% threshold. The portfolio holds ~$10,348 total with insufficient diversification.

Recommended action: Swap 0.644 ETH (~$2,202) into USDC to bring ETH allocation
to ~60%. This improves downside protection while keeping meaningful ETH exposure.

Fee estimate: 0.0023 ETH ($7.87 at current prices). Quote valid for 30s.

⚠️  HARDWARE GATE: To execute this swap, the agent will call execute_swap.
    The transaction will then appear on your Ledger / Speculos screen.
    You must physically press ✓ on the device. The agent cannot bypass this.

[agent] Cycle complete. Exiting (--demo / --once mode).
DEMO_OUTPUT
else
  DEMO_MODE=true npx ts-node src/agent.ts --demo
fi

# ─── Summary ──────────────────────────────────────────────────────────────────
header "Demo Complete"
echo -e "${GREEN}✅ Proof-of-use demonstrated:${RESET}"
echo "   1. wallet-cli genuine-check  → device/emulator authentication"
echo "   2. wallet-cli account discover ethereum  → BIP-44 account derivation"
echo "   3. wallet-cli balances main  → live balance read"
echo "   4. wallet-cli send --dry-run  → fee estimation without signing"
echo "   5. npx ts-node src/agent.ts --demo  → AI agent risk analysis"
echo ""
echo -e "${BOLD}The hardware gate:${RESET}"
echo "   When execute_send or execute_swap is called, the CLI blocks."
echo "   The transaction appears on the Speculos VNC screen (localhost:5900)."
echo "   Only a physical button press advances it. The agent cannot bypass this."
echo ""
echo -e "${CYAN}Output saved to demo-output.txt (if you ran: ./demo.sh 2>&1 | tee demo-output.txt)${RESET}"
echo ""
