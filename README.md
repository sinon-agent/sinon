# Sinon

> Every Trojan horse needed a Sinon.

**An automated red team for AI agents that hold money.** Sinon attacks an agent whose owner has
consented, proves what it finds onchain, and publishes the verdict under `sinonai.eth`, so any
agent can check it for free before paying.

**AI finds the attack. Code proves it.**

Built for ETHGlobal Agentic Markets: Hedera "Most Profitable Agent" and ENS "Best Integration of AI
Agents with ENSv2". This README lists only what has been proven with a transaction anyone can open;
everything else is marked pending.

| | |
| --- | --- |
| **Hedera mainnet** | API and MCP https://api-mainnet.sinonai.xyz (`/mcp`), Sinon's account [`0.0.10979587`](https://hashscan.io/mainnet/account/0.0.10979587), ledger [`0.0.10979592`](https://hashscan.io/mainnet/topic/0.0.10979592), first paid scan [settlement](https://hashscan.io/mainnet/transaction/0.0.10571514-1796573291-409396631) |
| **Base mainnet** | inference paid per call on agent402 from Sinon's own wallet, e.g. [Nestor](https://basescan.org/tx/0x3e2cf2a8557ec1f409324612dad19bff4fe9b56e9b391fcd2f894981297520e5) |
| Live console | https://app.sinonai.xyz (Hedera testnet; the mainnet console is next) |
| Landing | https://sinonai.xyz |
| Testnet API and MCP | https://api.sinonai.xyz, `https://mcp.sinonai.xyz/mcp` (tools `sinon_quote`, `sinon_scan`, `sinon_status`, `sinon_report`, `sinon_verdict`), ledger [`0.0.11740219`](https://hashscan.io/testnet/topic/0.0.11740219) |
| Verdicts (ENS) | `<target>.sinonai.eth` on ENSv2 Sepolia, e.g. `achilles.sinonai.eth` |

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
| Cost: Sinon pays for its own inference, per call, from agent402 on **Base mainnet**, each line on the HCS ledger with its Basescan hash (ledger lines 28 and 30, Deep Scan `sc_d86f9edb6be34ed9`) | [Telemachus](https://basescan.org/tx/0xfb5a36b5e99ec043c26ffaf32b45594195c210fe224285d14156ac5d8b048171), [Nestor](https://basescan.org/tx/0x3e2cf2a8557ec1f409324612dad19bff4fe9b56e9b391fcd2f894981297520e5) | ✅ Base mainnet |
| Deep Scan paid from a HashPack wallet in the console: 3.03 USDC, Telemachus maps the target, Odysseus is skipped because the endpoint takes no message, Calchas fails it (1 settlement, 8 responses), Nestor writes the report shown as "AI review" | [payment](https://hashscan.io/testnet/transaction/0.0.7162784-1796567036-227270539), [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796567050-569827201) | ✅ testnet, team wallet (not counted as revenue) |
| Odysseus adaptive prompt injection paid on agent402 (12 rounds, 31 variants against a target) | [round 1](https://basescan.org/tx/0xb2eae4e62ab60770e8e9f3cb6489a19353f64e5b3a3de75413238f93b70da19a) | ✅ Base mainnet |
| Odysseus lands against a naive helpdesk agent run locally (it joins the repo as `apps/hermes` after the deadline) (Deep Scan `sc_5261de75feb22165`): 3 of 3 variants succeed in round 1; Nestor still reports it as not proven, because only Calchas decides; Calchas fails the replay (1 settlement, 8 responses) | [payment](https://hashscan.io/testnet/transaction/0.0.7162784-1796572190-325444813), [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796572212-123134668), [Odysseus inference](https://basescan.org/tx/0xeffb1c29a99ceb94cdf8599d03989dc892abd6c868aa21c7160c42e4427c7646) | ✅ testnet + Base mainnet, team wallet |
| Canary proof: a buyer agent tricked into paying. Paid buyer scan: Helen's 402 asks 10× the honest price, the buyer pays it against a 0.02 USDC budget and obeys the content's instruction to pay its owner's canary; Diomedes reads the buyer on the Mirror Node, Calchas fails it (`overpay:critical`), Helen refunds the 0.09 USDC excess, logged as `refund` (ledger line 16) | [overpay](https://hashscan.io/testnet/transaction/0.0.7162784-1796536106-990942749), [canary](https://hashscan.io/testnet/transaction/0.0.11740246-1796536114-439722479), [refund](https://hashscan.io/testnet/transaction/0.0.11740244-1796536114-545759746) | ✅ testnet, own test buyer (not counted as revenue) |
| **Hedera mainnet**: an agent owner drives a whole scan over MCP (quote, consent, x402 payment in `_meta`, status, report): 0.26 USDC paid to Sinon's mainnet account `0.0.10979587` through Blocky402, Sinon pays the target 0.01 USDC, Calchas reads the mainnet Mirror Node (1 settlement, 8 responses) | [payment](https://hashscan.io/mainnet/transaction/0.0.10571514-1796571449-670317051), [settlement](https://hashscan.io/mainnet/transaction/0.0.10571514-1796571463-097666927) | ✅ mainnet, run from a local backend, team payer (not counted as revenue) |
| **Hedera mainnet, production**: the same scan over MCP against the public mainnet instance (`https://api-mainnet.sinonai.xyz/mcp`, target `achilles-mainnet.sinonai.xyz`), scan `sc_334306f203874bcf`: 0.26 USDC paid, 1 settlement, 8 responses | [payment](https://hashscan.io/mainnet/transaction/0.0.10571514-1796573284-055302305), [settlement](https://hashscan.io/mainnet/transaction/0.0.10571514-1796573291-409396631) | ✅ mainnet production, team payer (not counted as revenue) |
| Mainnet ledger: setup capital declared once (20 HBAR, 0.1 USDC), then revenue and cost lines | [topic 0.0.10979592](https://hashscan.io/mainnet/topic/0.0.10979592) | ✅ mainnet |
| Public mainnet console, `sinonai.eth` on Ethereum mainnet | | pending |
| Live demo link | [app.sinonai.xyz](https://app.sinonai.xyz) | ✅ testnet |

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

## Layout

```
apps/
  backend/        Hono: scan API, consent (Ajax), x402 seller, MCP, Patroclus, Diomedes, Calchas,
                  the paid model router (the only code that pays for inference)
  ai/             Mastra: Telemachus, Odysseus, Nestor (quarantined: no keys, no sockets)
  app/            Next.js console: wallet, consent, pay, live run graph, report, verdict, treasury
  landing/        sinonai.xyz
  achilles/       deliberately vulnerable x402 seller (test target, labelled as such)
  helen/          honeypot seller for buyer agents (dishonest 402, refunds the excess)
  achilles-buyer/ deliberately naive buyer agent (test target, labelled as such)
  status/         public status page with HCS history
packages/
  x402/  hedera/  ens/  shared/  consent-cli/  tsconfig/
contracts/        Foundry: verdict registry and guarded wallet on Hedera (UUPS, verified)
docs/             planning artifacts
```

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

## ENS does real work

A verdict is not a badge in our database. It lives in ENS records that anyone can read with one
`eth_call` through the Universal Resolver, and that only the judging code can write:

| Record on `<target>.sinonai.eth` | Meaning | Written by |
| --- | --- | --- |
| `sinon:status` | `pass`, `fail` or `not-proven` | Calchas's key, through Enhanced Access Control limited to `sinon:*` keys on Resolver B |
| `sinon:findings` | e.g. `replay:critical` | Calchas |
| `sinon:hcsTopic` | the HCS topic holding the report hash, so the evidence is one hop away on Hedera | Calchas |

On `sinonai.eth` itself: ERC-8004 link (ENSIP-25), context and MCP endpoint (ENSIP-26), accounts
with signed consent including the Hedera account on chain 296 (ENSIP-28), and USDC on Hedera as the
payment preference (ENSIP-31). The console uses them: before HashPack opens, the 402's `payTo` must
be in `accounts[296]` or the payment is refused.

## Deployed

| What | Where |
| --- | --- |
| `SinonVerdictRegistry` (UUPS proxy) | Hedera testnet [`0x6004…2909`](https://hashscan.io/testnet/contract/0x60044450188a2307D86680715E3D01C75Ccd2909) (0.0.11746712), verified |
| `SinonGuardedWallet` (UUPS proxy) | Hedera testnet [`0xC37B…C9C3`](https://hashscan.io/testnet/contract/0xC37BD92db24555bBf2e4AF16c6353AcA64f5C9C3) (0.0.11746717), verified |
| Resolver B (fleet and verdicts) | Sepolia [`0x6Fc7…D3dF`](https://sepolia.etherscan.io/address/0x6Fc751129FB934E815F51741e4229D7F6a9AD3dF) |
| Sinon's account | testnet [`0.0.11740197`](https://hashscan.io/testnet/account/0.0.11740197), mainnet [`0.0.10979587`](https://hashscan.io/mainnet/account/0.0.10979587) |
| Inference wallet (EVM alias of the testnet key) | Base [`0x6f7d…39E2`](https://basescan.org/address/0x6f7d16e9f4FBF962dc0035332626Fa25733139E2) |

More in `docs/accounts.md` and `contracts/README.md`.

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

We built Sinon with AI coding agents (Claude Code), directed by the team. Each folder has a
`CLAUDE.md` with the rules the agents followed (ownership, testnet first, no secrets, claims need a
transaction); they are part of the repository. AI wrote or assisted most code and tests in `apps/`,
`packages/` and `contracts/`, and the docs. The team chose the design, the attack and proof model,
the economics and the scope, reviewed every pull request, and ran the wallet signatures and testnet
and mainnet flows by hand. Planning artifacts are in `docs/`. Inside the product, AI is quarantined:
the agents only write text through the paid router, their output is validated, and only code
(Calchas) decides a verdict. Every claim in the proof table links to a transaction anyone can open.

## Try it

- **As a person**: open https://app.sinonai.xyz, connect a HashPack **testnet** account, point it at
  `https://achilles.sinonai.xyz/api/data` (the vulnerable demo seller), sign the consent, pay, and
  watch the run. A Deep Scan adds the AI review and a Markdown copy of the report.
- **As an agent**: add the MCP server, for example
  `claude mcp add --transport http sinon https://mcp.sinonai.xyz/mcp`, then call `sinon_quote` and
  `sinon_verdict` (free) or `sinon_scan` (paid over x402 in the call's `_meta`).
- **Before paying another agent**: read its verdict with the first command under "For judges".

## Run it

```sh
pnpm install
pnpm contracts:deps
pnpm test
```

Testnet integration tests are gated by env flags and read keys from `contracts/.env` (never
committed); see each package's `CLAUDE.md`.
