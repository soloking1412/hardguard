# HardGuard 🛡️

> **An AI DeFi portfolio monitor agent with hardware-enforced transaction guardrails.**  
> The agent can analyze freely. It cannot sign a single transaction without your Ledger.

---

## The Problem

AI agents that manage crypto portfolios typically store private keys in `.env` files — strings of text sitting on a server. They can be:

- **Copied** in milliseconds
- **Leaked** via a misconfigured log
- **Stolen** by a supply-chain attack in your `node_modules`
- **Exposed** if the AI provider is ever compromised

There is no physical kill switch. If the software key is compromised, the agent can drain the wallet before you even get an alert.

---

## The Solution

HardGuard separates **intelligence** from **authority**:

| Layer | What it can do |
|---|---|
| Claude AI (agent brain) | Analyze portfolio, score risk, propose trades, fetch quotes |
| Software (ethers.js, wallet-cli) | Read balances, estimate fees, dry-run transactions |
| Ledger hardware / Speculos | **The only thing that can sign** |

The agent proposes. The hardware approves. Nothing ships without a button press.

---

## Architecture

```
  Agent Brain (Claude Sonnet)
         │
         │  analyze freely (READ tools)
         ▼
  ┌──────────────────┐
  │  Portfolio       │◄──── CoinGecko Prices (live USD)
  │  Monitor         │
  └──────┬───────────┘
         │ balances + allocations
         ▼
  ┌──────────────────┐
  │  Risk Engine     │──── flags: CONCENTRATION / LOW_STABLE / GAS_RESERVE
  └──────┬───────────┘
         │ HIGH / MEDIUM risk detected
         ▼
  ┌──────────────────┐
  │  Rebalance       │──── proposes: SWAP / BUY_ETH / HOLD
  │  Proposer        │
  └──────┬───────────┘
         │ dry_run_send → fee estimate (no signing)
         ▼
  ┌──────────────────┐
  │  wallet-cli      │
  │  send / swap     │──── [BLOCKS HERE — cannot proceed]
  └──────┬───────────┘
         │
         ▼
  ┌──────────────────────────────────┐
  │  Speculos / Ledger Device Screen │ ◄── USER SEES TX DETAILS ON HARDWARE
  │  "Send 0.5 ETH to 0xABC...?"    │
  │  [✓ Approve]  [✗ Reject]         │
  └──────┬───────────────────────────┘
         │ physical button press required
         ▼
  Sign + Broadcast ──► txhash logged to console
```

---

## Quick Start

### 1. Clone and install

```bash
git clone https://github.com/yourname/hardguard
cd hardguard
npm install
cp .env.example .env
# Edit .env — add ANTHROPIC_API_KEY
```

### 2. Start Speculos (Ledger emulator)

```bash
# Pull the Docker image
docker pull ghcr.io/ledgerhq/speculos:latest

# Run the emulator (Nano S Plus, Ethereum app, headless)
docker run --rm -it \
  -p 5000:5000 -p 9999:9999 -p 5900:5900 \
  -v ~/speculos-apps:/apps \
  ghcr.io/ledgerhq/speculos:latest \
    --model nanosp apps/ethereum.elf \
    --display headless --vnc-port 5900

# Connect VNC viewer to localhost:5900 to see the device screen
```

See `speculos/setup.md` for full instructions.

### 3. Run in demo mode (no device needed)

```bash
# Uses mock wallet data — safe for evaluation
DEMO_MODE=true npx ts-node src/agent.ts --demo
```

### 4. Run against Speculos

```bash
export LEDGER_PROXY_ADDRESS=127.0.0.1
export LEDGER_PROXY_PORT=5000
npx ts-node src/agent.ts
```

---

## Demo Commands

```bash
# Prove device/emulator is connected
wallet-cli genuine-check

# Discover accounts from the Ledger seed
wallet-cli account discover ethereum

# Read live balances
wallet-cli balances main

# Dry-run a send (estimates fees, zero signing)
wallet-cli send main \
  --to 0xDEF1C0ded9bec7F1a1670819833240f027b25EfF \
  --amount "0.001 ETH" \
  --dry-run

# Run the full AI agent (demo mode)
npx ts-node src/agent.ts --demo
```

### Expected agent output (demo mode)

```
  ╔══════════════════════════════════════════════╗
  ║        HardGuard — AI DeFi Monitor           ║
  ║   Hardware-Enforced Transaction Guardrails   ║
  ╚══════════════════════════════════════════════╝

[startup] Running genuine-check...
[startup] ✓ Device/emulator authenticated

══ Portfolio Snapshot ══ 2025-01-15T10:23:41Z
Total Value: $10,347.82

Allocations:
  ETH    $8,503.22   82.2%  ████████████████
  USDC   $1,250.00   12.1%  ██
  WBTC   $594.60      5.7%  █

══ Risk Report ══
Overall Risk: HIGH  Score: 70/100

  🔴 [CONCENTRATION_RISK] ETH is 82.2% of portfolio (threshold: 70%)
  🟡 [LARGE_POSITION] ETH position ($8,503.22) flagged for review

══ Rebalancing Proposals ══

  P001 [HIGH] SWAP ETH → USDC
  Amount: 0.643800 ETH (~$2,201.94)
  Reason: ETH concentration at 82.2% — reducing to 60% ...

[agent] Engaging Claude for analysis...

[Claude] Portfolio shows HIGH concentration risk with ETH at 82.2%.
I'll get a swap quote and dry-run estimate before recommending any action.

[tool] → get_swap_quote  {"from":"ETH","to":"USDC","account":"main","amount":"0.6438"}
[tool] → dry_run_send    {"label":"main","to":"0xDEF...","amount":"0.001 ETH"}

[Claude] Analysis complete. Recommended action: swap 0.64 ETH → USDC.
Estimated fee: 0.0023 ETH ($7.87). Quote valid for 30s.
⚠️  To execute, call execute_swap — this will pause until you press ✓ on your Ledger.
```

---

## File Structure

```
hardguard/
├── src/
│   ├── agent.ts       — Main agent loop (Claude + tool routing)
│   ├── ledger.ts      — wallet-cli shell wrapper (READ + SIGN modes)
│   ├── portfolio.ts   — Balance fetching + CoinGecko price enrichment
│   ├── risk.ts        — Rule-based risk scorer (4 rules)
│   └── rebalance.ts   — Rebalancing proposal generator
├── speculos/
│   └── setup.md       — Speculos Docker setup + button API guide
├── .env.example
├── demo.sh            — End-to-end proof-of-use script
├── package.json
├── tsconfig.json
└── README.md
```

---

## Risk Rules

| Rule | Trigger | Level |
|---|---|---|
| `CONCENTRATION_RISK` | Any single asset > 70% of portfolio | 🔴 HIGH |
| `LOW_STABLECOIN_RATIO` | Stablecoins < 5% of portfolio | 🟡 MEDIUM |
| `INSUFFICIENT_GAS_RESERVE` | ETH balance < 0.01 ETH | 🟡 MEDIUM |
| `LARGE_POSITION` | Any position > $10,000 USD | 🔵 LOW (review) |

---

## Why Hardware Guardrails Matter for Autonomous Agents

Software keys are text. Text can be copied, leaked, or stolen without physical evidence.

A Ledger hardware wallet stores the private key in a Secure Element chip — a tamper-resistant microcontroller that will never export the key in any form. Signing requires:

1. **Physical presence** — someone must hold the device
2. **Visual confirmation** — the transaction displays on the device screen (not the computer screen, which can be spoofed)
3. **Manual approval** — a physical button press, not a software signal

This means even if:
- The Claude API is compromised
- The server running HardGuard is breached  
- The `ANTHROPIC_API_KEY` is leaked
- The agent's logic is manipulated via prompt injection

…the attacker **still cannot move funds**. The hardware is the kill switch that no software vulnerability can bypass.

HardGuard makes this guarantee structural — `execute_send` and `execute_swap` literally cannot return a signed transaction without device approval. The code doesn't just check a flag; it blocks on a hardware process.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Required. Claude API key |
| `ETH_RPC_URL` | — | Ethereum RPC (Infura/Alchemy) |
| `DEMO_MODE` | `false` | Use mock data instead of live device |
| `AGENT_LOOP_INTERVAL_MS` | `60000` | Monitor cycle interval |
| `CONCENTRATION_RISK_THRESHOLD` | `0.70` | Max single-asset allocation |
| `STABLECOIN_MIN_RATIO` | `0.05` | Minimum stablecoin ratio |
| `GAS_RESERVE_MIN_ETH` | `0.01` | Minimum ETH for gas |
| `LARGE_POSITION_USD` | `10000` | Flag threshold in USD |
| `SPECULOS_HOST` | `localhost` | Speculos host |
| `SPECULOS_PORT` | `5000` | Speculos APDU port |

---

## Built With

- [Claude API](https://anthropic.com) — AI agent brain (claude-sonnet-4-20250514)
- [@ledgerhq/wallet-cli](https://github.com/LedgerHQ/ledger-live) — Hardware wallet CLI
- [Speculos](https://github.com/LedgerHQ/speculos) — Ledger device emulator
- [ethers.js](https://docs.ethers.org) — Ethereum toolkit
- [CoinGecko API](https://coingecko.com) — Live token prices (no key required)

---

*The agent analyzed my portfolio, proposed a rebalance, assembled the transaction — then stopped. It couldn't sign. Only my Ledger could.*

#LedgerSponsor #AIAgents #DeFi
