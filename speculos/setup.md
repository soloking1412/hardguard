# Speculos — Ledger Device Emulator Setup

Speculos lets you emulate a Ledger Nano S Plus running the Ethereum app without a physical device.
This is the proof-of-use environment for HardGuard.

---

## Prerequisites

- Docker (Desktop or Engine) installed and running
- `wallet-cli` installed globally: `npm install -g @ledgerhq/wallet-cli`
- Port 5000 (APDU), 9999 (seed API), 5900 (VNC) available

---

## Step 1 — Pull the Speculos image

```bash
docker pull ghcr.io/ledgerhq/speculos:latest
```

---

## Step 2 — Download the Ethereum app ELF

Ledger publishes pre-built ELF files for each device. For Nano S Plus:

```bash
mkdir -p ~/speculos-apps
# Download from Ledger's official GitHub releases or extract from a LNS+ firmware package.
# For testing, use the sample ELF from the speculos test fixtures:
wget -O ~/speculos-apps/ethereum.elf \
  https://github.com/LedgerHQ/speculos/raw/master/tests/elfs/ethereum_nanosp.elf
```

> **Note:** For production proof, extract the real app ELF from Ledger Live's cache at:
> - macOS: `~/Library/Application Support/Ledger Live/ethereum/`
> - Linux:  `~/.config/Ledger Live/ethereum/`

---

## Step 3 — Run Speculos

```bash
docker run --rm -it \
  -p 5000:5000 \
  -p 9999:9999 \
  -p 5900:5900 \
  -v ~/speculos-apps:/apps \
  ghcr.io/ledgerhq/speculos:latest \
    --model nanosp \
    apps/ethereum.elf \
    --display headless \
    --vnc-port 5900 \
    --api-port 5000 \
    --seed "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
```

Flags explained:
- `--model nanosp` — emulates Nano S Plus hardware
- `--display headless` — no local GUI; use VNC to see the screen
- `--vnc-port 5900` — connect a VNC viewer (e.g. TigerVNC, RealVNC) to `localhost:5900`
- `--api-port 5000` — APDU over TCP; wallet-cli connects here
- `--seed "..."` — deterministic test seed (NEVER use a seed with real funds)

---

## Step 4 — View the emulated screen (optional but recommended for demos)

Install a VNC viewer and connect to `localhost:5900` (no password needed).
You will see the Nano S Plus UI. Transactions awaiting approval appear here.

**Screenshot opportunity:** When HardGuard calls `execute_send`, the Speculos screen
shows the transaction details and waits for button presses — this is the hardware gate.

Simulate button presses via the Speculos API:
```bash
# Press the right button (confirm)
curl -X POST http://localhost:5000/button/right -d '{"action":"press-and-release"}'

# Press both buttons (final confirm / approve)
curl -X POST http://localhost:5000/button/both -d '{"action":"press-and-release"}'

# Press the left button (reject)
curl -X POST http://localhost:5000/button/left -d '{"action":"press-and-release"}'
```

---

## Step 5 — Connect wallet-cli to Speculos

wallet-cli auto-discovers Speculos via TCP on port 5000. Set the environment variable:

```bash
export LEDGER_PROXY_ADDRESS=127.0.0.1
export LEDGER_PROXY_PORT=5000
```

Or pass inline:

```bash
LEDGER_PROXY_ADDRESS=127.0.0.1 LEDGER_PROXY_PORT=5000 wallet-cli genuine-check
```

---

## Step 6 — Proof-of-use commands

Run these commands to capture proof that wallet-cli + Speculos are working:

```bash
# 1. Authenticate the emulated device
wallet-cli genuine-check

# 2. Discover accounts from the test seed
wallet-cli account discover ethereum

# 3. Read balances (requires Ethereum node or mock)
wallet-cli balances main

# 4. Dry-run a transaction (NO signing, safe for demo)
wallet-cli send main \
  --to 0xDEF1C0ded9bec7F1a1670819833240f027b25EfF \
  --amount "0.001 ETH" \
  --dry-run

# 5. Screenshot the Speculos VNC screen showing the pending tx
# (Connect VNC viewer to localhost:5900)
```

Save terminal output to `demo-output.txt`:
```bash
./demo.sh 2>&1 | tee demo-output.txt
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `docker: command not found` | Install Docker Desktop |
| `port 5000 already in use` | `lsof -i :5000` and kill the conflict |
| `wallet-cli: command not found` | `npm install -g @ledgerhq/wallet-cli` |
| `genuine check failed` | Ensure Speculos is running and LEDGER_PROXY_ADDRESS is set |
| VNC shows blank screen | Ethereum app needs a moment to load — wait 5s and retry |
| `ECONNREFUSED :5000` | Speculos container isn't running or port mapping is wrong |

---

## Docker Compose (optional convenience)

```yaml
# speculos/docker-compose.yml
version: "3.9"
services:
  speculos:
    image: ghcr.io/ledgerhq/speculos:latest
    ports:
      - "5000:5000"
      - "9999:9999"
      - "5900:5900"
    volumes:
      - ~/speculos-apps:/apps
    command: >
      --model nanosp
      apps/ethereum.elf
      --display headless
      --vnc-port 5900
      --api-port 5000
      --seed "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about"
```

```bash
docker compose -f speculos/docker-compose.yml up
```
