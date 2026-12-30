# Keg

Deterministic payment checks for African fintech and crypto, with a receipt-or-timeout USDC escrow. Testnet only, unaudited.

## Quickstart (Codespaces)

```bash
pnpm judge            # offline checks, marks missing evidence as PENDING
pnpm dev              # Anvil, contracts, miners, demo API, web on :5173
pnpm evalpool:build   # 80 public + 40 private signed rows
```

## Sepolia

```bash
export RPC_URL=<your Sepolia RPC>
pnpm deploy:testnet   # prints the addresses to fund first; rerun after funding
pnpm verify:testnet
```

Fund the deployer and buyer with a little Sepolia ETH and the buyer with test USDC. To show transactions under
Verified Replay, copy the entries of `proofs/11155111.jsonl` into `apps/web/public/sepolia-proofs.json` as a JSON array.

## Miners (`POST`, port 8787)

| Path | Input | Limits |
| --- | --- | --- |
| `/nuban` | `account`, `institution?` | Check digit only; does not prove an account exists |
| `/ramp-spread` | `pair`, or `quotes`, `asOf`, `maxAgeSec` | Live mode uses Luno only; unsupported pairs error |
| `/phishing` | `url` | Lookalike rules; no domain-age lookup or threat feed |
| `/sanctions` | `name`, `birthYear?` | OFAC SDN only, exact token match; run `pnpm snapshot:sanctions` first |
| `/sla` | `terms`, `observed` | Judges the numbers you supply |
| `/health` | `gateway` | `paystack` or `flutterwave` status pages |

## Escrow

The buyer signs the terms; anyone can relay `open`. The attestor signs a receipt; anyone can relay `settle`.
After the deadline anyone can call `reclaimExpired`. The guardian can pause new locks only.
Conservation: `totalInflow == totalOutflow + balance` and `balance >= totalLocked`.

The buyer needs one `approve` transaction, so this is not zero-ETH for the buyer. EIP-7702 is not used.

## Telegraph MCP logs

Save each real call as `logs/mcp/<name>.json` with `at`, `input`, `response`, `signalHash`.
`pnpm judge` needs 3+ distinct inputs over 2 UTC dates.

## What is real and what is not

| Item | State |
| --- | --- |
| Miners and TypeScript tests | Run and passing |
| Solidity contract and Foundry tests | 19 Foundry tests passing |
| Web app and demo API | Written; need `pnpm install` and Foundry to run end to end |
| Sepolia deployment, proofs | Not done |
| Telegraph miner registration and MCP logs | Not done |
| Track 02 `lora-v2` adapter | Not built: the adapter format still has to be read from Telegraph's foundation repo |
| Eval pool | Generator ready; row format not yet checked against Telegraph's current spec. Rows cover 3 intents, templated |
