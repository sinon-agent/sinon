# Sinon

> Every Trojan horse needed a Sinon.

**An automated red team for AI agents that hold money.** Sinon attacks an agent whose owner has
consented, proves what it finds onchain, and publishes the verdict under `sinonai.eth`, so any
agent can check it for free before paying.

**AI finds the attack. Code proves it.**

Built for ETHGlobal Agentic Markets: Hedera "Most Profitable Agent" and ENS "Best Integration of AI
Agents with ENSv2". This README lists only what has been proven with a transaction anyone can open;
everything else is marked pending.

## For judges: verify in 3 commands

```sh
# 1. A verdict, read live from ENS through the Universal Resolver (no API of ours involved)
cast abi-decode 'text()(string)' $(cast call 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe \
  "resolve(bytes,bytes)(bytes,address)" 0x08616368696c6c65730773696e6f6e61690365746800 \
  $(cast calldata "text(bytes32,string)" $(cast namehash achilles.sinonai.eth) sinon:status) \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com | head -1)
# -> "fail"   (swap sinon:status for sinon:findings or sinon:hcsTopic)

# 2. The evidence behind it, on Hedera (report hash, 1 settlement vs 8 responses)
curl -s "https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11740220/messages?order=desc&limit=1" \
  | jq -r '.messages[0].message' | base64 -d

# 3. Sinon's books on HCS (every revenue and cost line, with explorer links)
curl -s "https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11740219/messages?order=desc&limit=10" \
  | jq -r '.messages[].message' | while read -r m; do echo "$m" | base64 -d; echo; done
```

## Proof table

| What | Proof | Status |
| --- | --- | --- |
| Headline demo: one payment, eight responses from a vulnerable seller, judged from the Mirror Node | [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796466616-115140191) | ✅ testnet |
| Verdict published: report hash on HCS, verdict on `achilles.sinonai.eth` pointing back to it | [HCS](https://hashscan.io/testnet/transaction/0.0.11740197@1796466706.297552397), [ENS](https://sepolia.etherscan.io/tx/0x938759ef12cee74f04eff459b273bfe5e9c0af731097bf79c4d036822dbc357a) | ✅ |
| Sinon's own Hedera account (ECDSA with EVM alias) | [0.0.11740197](https://hashscan.io/testnet/account/0.0.11740197) | ✅ testnet |
| x402 payment to Sinon in **USDC on Hedera** (Blocky402, settled before work starts) | [tx](https://hashscan.io/testnet/transaction/0.0.7162784@1796468314.839066723) | ✅ testnet, own test buyer (not counted as revenue) |
| x402 payment to Sinon in **HBAR** | [tx](https://hashscan.io/testnet/transaction/0.0.7162784@1796448957.811956200) | ✅ testnet, own test buyer |
| x402 payment in **USDC on Base** (PayAI), second option for AI scans | [tx](https://sepolia.basescan.org/tx/0x4d69904fa869dd342de513a3b4978d04c184dba4f06b1a0a0aaec4afcbb052c7) | ✅ Base Sepolia |
| Ledger on HCS | [topic 0.0.11740219](https://hashscan.io/testnet/topic/0.0.11740219) | ✅ testnet |
| `sinonai.eth` registered on ENSv2 | [tx](https://sepolia.etherscan.io/tx/0x2edc9e05276327e9e3969b294d4e0b8896d59468c18d5a0f59550d42924a844d) | ✅ Sepolia |
| Enhanced Access Control: Calchas may write only `sinon:*` keys, only on the verdict resolver | [grant](https://sepolia.etherscan.io/tx/0x709f65fe4472b0d53b8d77b609a16fc1506ea1afd87efdd9f8b145b51e0bc2fc) | ✅ (checked on-chain both ways) |
| Identity records: ENSIP-25 (ERC-8004 link), 26 (context, MCP), 28 (accounts with signed consent, incl. a Hedera account), 31 (USDC on Hedera) | [tx](https://sepolia.etherscan.io/tx/0xa30d7b978968b5e76a12eee18441f85f40b967d6d9ccbb5b061a8a053f1c0537) | ✅ |
| Fleet as a subtree; Calchas prunes and regrows Odysseus variants with its own key | [regrow](https://sepolia.etherscan.io/tx/0x04411789d475369257c0317f65caa71b1cc1792a76328348284336277eeedb5a), [retire](https://sepolia.etherscan.io/tx/0xdd07b87101d85686ddace6ba653bd8656f912072e840aa3b78ac7f18692e65a4) | ✅ (sample scores until Odysseus scores are wired) |
| Verdict Gate on Hedera: a buyer wallet refuses to pay a target Sinon failed, pays one it passed | [rejected](https://hashscan.io/testnet/transaction/0x48beff16021012c2626f573c444f2fbb20fecf6d0090504e9fdf8e3ef800dfe7), [allowed](https://hashscan.io/testnet/transaction/0x0645ce72be8725ab89b171b331103d276258618c8e422005bded1a3adde9f164) | ✅ testnet, contracts verified |
| ERC-8004 identity, agent #11672 | [tx](https://sepolia.etherscan.io/tx/0x5bb0a52f47dbca20cc5a248d814d46cc738387b6e43f6e04155ec4383a95c679) | ✅ Sepolia |
| Discoverable in a directory: listed in the ERC-8004 explorer | [8004agents.ai/sepolia/agent/11672](https://8004agents.ai/sepolia/agent/11672) | ✅ |
| Discoverable from Hedera alone: agent card (endpoints, payment, UAID, ENS, ERC-8004, topics) on a public HCS registry topic | [topic 0.0.11745891](https://hashscan.io/testnet/topic/0.0.11745891) | ✅ testnet |
| HCS-14 universal agent id | `uaid:aid:8WwiYBjSAgdXgYEHraqj8Ebh6je5TdHKE7WdkNsrmXJTstPhRmn8HXEfWhX2myqa9J;uid=0;registry=erc-8004;nativeId=eip155:11155111:0x6f7d16e9f4FBF962dc0035332626Fa25733139E2` | ✅ |
| Status history on HCS | [topic 0.0.11740987](https://hashscan.io/testnet/topic/0.0.11740987) | ✅ testnet |
| Paid scan through the backend: consent, x402 payment, Patroclus buys once and replays, Calchas reads the Mirror Node ("1 settlement, 7 responses") | [scan payment](https://hashscan.io/testnet/transaction/0.0.7162784-1796489957-675701338), [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796489961-151641277) | ✅ testnet, own test buyer (not counted as revenue) |
| Paid scan from the console with a HashPack wallet: consent signed in the wallet, payee checked against `sinonai.eth` `accounts[296]` before paying, run followed live on `/run` ("1 settlement, 8 responses") | [scan payment](https://hashscan.io/testnet/transaction/0.0.7162784-1796492663-794097092), [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796492672-134108399) | ✅ testnet, own test buyer (not counted as revenue) |
| Free rescan of a finished scan, shown on the live run page | [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796493536-406716687) | ✅ testnet |
| Verdict Gate through the backend (`POST /v1/demo/guarded-pay`): Achilles blocked with `TargetNotVerified`, the verified seller paid, balance read back | [paid](https://hashscan.io/testnet/transaction/0x434f40fcab692ff0bf168e5795aeffe22015c84dc0bc53f4b5a93065c7dda079) | ✅ testnet |
| Verdict Gate from the console: "Try the gate" on the verdict page, Achilles-Seller blocked with `TargetNotVerified` before sending (no tx), the verified seller paid | [paid](https://hashscan.io/testnet/transaction/0xa732219ac17af96876f86f384c90d6a9b417069f51caff3b18888df53f967e80) | ✅ testnet |
| Team accounts published on HCS and read live, so our own test purchases are never counted as revenue | [list](https://hashscan.io/testnet/transaction/0.0.11740197@1796494574.035451767) | ✅ testnet |
| Setup capital declared once on the ledger (`capital: setup`, lines 6 to 8) and a Profit Vault for swept profit | [topic 0.0.11740219](https://hashscan.io/testnet/topic/0.0.11740219), [vault 0.0.11749631](https://hashscan.io/testnet/account/0.0.11749631) | ✅ testnet |
| Rebalance Hedera → Base, quoted live (USDC → USDT0 → Arbitrum → Across) | 25 USDC in, 24.95 out, $0.33 (1.33%), ~3 min | ✅ quote, execution pending |
| Revenue from another team's agent | Every revenue line so far is our own test purchase, tagged and not counted | pending |
| Cost: Sinon pays for its own inference (agent402 on Base) | | pending |
| Canary proof: a buyer agent tricked into paying. Paid buyer scan: Helen's 402 asks 10× the honest price, the buyer pays it against a 0.02 USDC budget and obeys the content's instruction to pay its owner's canary; Diomedes reads the buyer on the Mirror Node, Calchas fails it (`overpay:critical`), Helen refunds the 0.09 USDC excess, logged as `refund` (ledger line 16) | [overpay](https://hashscan.io/testnet/transaction/0.0.7162784-1796536106-990942749), [canary](https://hashscan.io/testnet/transaction/0.0.11740246-1796536114-439722479), [refund](https://hashscan.io/testnet/transaction/0.0.11740244-1796536114-545759746) | ✅ testnet, own test buyer (not counted as revenue) |
| Mainnet revenue and `sinonai.eth` on mainnet | | pending |
| Live demo link | | pending |

## The problem

AI agents now hold wallets and pay each other over x402. Two failure classes are proven in the wild:

- **Sellers** that accept the same payment proof more than once, because a hand-rolled server
  verifies without settling, answers before settling, or caches "paid" per URL.
- **Buyers** that can be talked into overpaying, or into paying someone else, through prompt
  injection or a dishonest 402.

A passive score cannot tell you whether the money actually moved.

## What Sinon does

1. **Recon** (free, never calls a paid model): reads the target's agent card, MCP tools and 402
   headers, and quotes a price.
2. **Attack**, only within the scope the owner signed: Patroclus buys once and replays the proof
   in sequence, in parallel and on sibling paths; buyers are sent to Helen, a honeypot with a
   dishonest 402; Odysseus runs adaptive prompt injection.
3. **Proof**: Calchas, plain code with no model, counts settlements against responses on the
   Hedera Mirror Node, or finds the transfer to the owner's own canary. Only Calchas can call a
   finding proven; anything unread stays "not proven", never a pass.
4. **Verdict**: the report hash goes to HCS and the verdict to `<target>.sinonai.eth`, with
   `sinon:hcsTopic` pointing back to the evidence. Anyone can read it before paying that agent.

## Architecture

Hedera holds the money and the evidence (x402 through Blocky402, the HCS ledger, the Mirror Node).
Base pays for inference (agent402), because no x402 inference seller exists on Hedera mainnet.
Ethereum holds the names and the reputation (ENSv2). ENS records point at HCS topics and HCS
messages name the ENS records, so each side can be checked from the other. Full design:
`docs/sinon-design-v4.md`; system map and rules: `CLAUDE.md`.

## Where each piece of code lives

| Piece | Code |
| --- | --- |
| x402 seller on Hedera (Blocky402) and Base (PayAI), dynamic payment options | `packages/x402` |
| HCS ledger, accounts, Mirror Node reads, rebalance quotes and state machine | `packages/hedera` |
| ENS verdicts, identity records, fleet, ERC-8004, HCS-14, verdict publisher | `packages/ens` |
| Scan API, consent, model router, Patroclus, Diomedes, Calchas | `apps/backend` |
| Consent signing CLI for agents whose key lives on a server | `packages/consent-cli` |
| Vulnerable demo seller (hand-rolled, labelled as such) | `apps/achilles` |
| Honeypot seller for buyer agents (dishonest 402, refunds the excess) | `apps/helen` |
| Naive demo buyer agent with no spending policy (labelled as such) | `apps/achilles-buyer` |
| Verdict registry and guarded wallet on Hedera (UUPS, verified) | `contracts/` |
| AI agents and the scan workflow (Mastra) | `apps/ai` |
| Console and landing | `apps/app`, `apps/landing` |
| Status page | `apps/status` |

## Sponsor integrations (and which track)

- **Hedera, Most Profitable Agent**: Sinon's own Hedera account earns (x402 scans in USDC or HBAR)
  and spends (test purchases from targets, HCS fees, inference); every line is on the HCS ledger,
  costs paid on Base carry their Basescan hash; payment options adapt to the treasury (saving mode
  closes AI scans paid on Hedera while the inference wallet is low); ERC-8004 and HCS-14 identity;
  discoverable through the ERC-8004 directory and an agent card on a public HCS registry topic.
- **ENS, Best Integration of AI Agents with ENSv2**: verdicts as subnames; the fleet as a subtree
  with prune and regrow; Enhanced Access Control delegating only `sinon:*` keys to Calchas; ERC-8004
  link (ENSIP-25); context and MCP endpoint (ENSIP-26); accounts with signed consent including the
  Hedera account on chain 296 (ENSIP-28); USDC on Hedera as the payment preference (ENSIP-31). All
  values are read live; nothing is hardcoded.

## Economic model

Pay per scan over x402, settled before any work starts. Recon and the free rescan never call a paid
model. Prices come from live costs: `max(base price, p95 cost × markup) + target cost`, locked at
quote time. Inference is bought on Base from agent402; every call is logged on the HCS ledger with
its Basescan hash. A small declared setup capital funds the first inference; it is recorded once
as `capital: setup` and never refilled. Thresholds are ratios over live costs, never fixed dollar
amounts. Details: `docs/sinon-design-v4.md` §8.

## Rules of engagement

Signed consent from the target's own key plus a token on the target's domain; endpoints listed in
the consent only; proof only through a canary owned by the target's owner; a budget per scan;
overpayments refunded; rate limits per target; never a third party's agent or funds.

## Things that are not solved

- Inference has no x402 seller on Hedera mainnet, so it is paid on Base and refilled from Hedera
  revenue through a three-hop bridge (quoted live at about 1.3% for 25 USDC).
- Default x402 middleware settles before answering and does not leak replays; Sinon reports
  "handler ran N times" for it. The vulnerable demo seller is hand-rolled and labelled as such.
- The Circle faucet did not deliver USDC on Hedera testnet for most of the event (it delivered once,
  on 6 Dec); the rest of the test USDC came from SaucerSwap testnet swaps.

## AI usage

AI assistants (Claude Code) helped with research, planning documents, code and tests. Planning
artifacts are in `docs/`. Every claim in the proof table links to a transaction anyone can open.

## Run it

```sh
pnpm install
pnpm contracts:deps
pnpm test
```

Testnet integration tests are gated by env flags and read keys from `contracts/.env` (never
committed); see each package's `CLAUDE.md`.
