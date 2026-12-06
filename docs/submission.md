# ETHGlobal Agentic Markets: submission draft

A ready-to-copy draft for the submission form on the Hacker Dashboard. Fields marked
**TODO(team)** need a person: agents do not fill in names, accounts or emails, and a person
reviews and presses Submit.

## Event rules that shape this draft

Read from the event's details page and prizes page on 6 Dec 2026:

- Deadline: **Sunday 6 December 2026, 12:00 pm EST** (Monday 7 December, 00:00 WIB). Late
  submissions are not accepted.
- Demo video: **2 to 4 minutes** (event rule). The Hedera prize asks for five minutes or less, so
  4:00 is the hard limit.
- Up to **3 partner prizes**. For each one: how we used the partner's tools, feedback, comments.
- AI tools: say where and how they were used, which parts and files. Planning artifacts and prompts
  must be in the repository.
- Classic track: everything built after the event started; no large single commits.
- The ENS prize does not accept a video alone: a live demo URL is required.
- Finalist judging requires (form checklist): a live deployment anyone can open (not a video,
  repo or slides), a demo video uploaded to ETHGlobal.com, 2 to 4 minutes, at least 720p, **audio
  without music**, a fully completed form and a public GitHub repository. ETHGlobal checks these
  before judging and removes incomplete projects from the queue.

## The form, step by step

| Step | What it asks | Where the answer is below |
| --- | --- | --- |
| 1. Details | Project name, short description, description, how it's made | Project name, Short description, Description, How it's made |
| 2. GitHub | Connect the repository | Links |
| 3. Images | Square logo, 16:9 cover, 3 to 6 screenshots | Images |
| 4. Tech stack | Dropdown plus "other technologies" | Tech stack |
| 5. Track and prizes | Track, Finalist opt-in, up to 3 partner prizes with explanation and feedback | Track and prizes, Partner prizes |
| 6. Video and Future | Demo video, plans after the hackathon | Demo video, Future |

## Fields that need a person

| Field | Value |
| --- | --- |
| Team name | TODO(team) |
| Members and their ETHGlobal accounts | TODO(team) |
| Contact emails | TODO(team) |
| Demo video URL | TODO(team): on hold |
| Track | Building from Scratch (Classic), with Finalist judging |

## Project name

Sinon

## Short description

An automated red team for AI agents that hold money: AI finds the attack, the chain proves it.

## Description

AI agents now hold wallets and pay each other over x402. Two kinds of failure already happen: a
seller that accepts the same payment proof more than once, so one payment buys many answers, and a
buyer that can be talked into overpaying or into paying someone else. A score from reading code or
headers cannot tell you whether money actually moved.

Sinon is a red team you hire for your own agent. The owner signs a consent with the agent's own
key and serves a token on the agent's domain; nothing runs before that, and nothing runs before
the scan is paid over x402 on Hedera. Then Sinon attacks, but only inside the scope that was
signed:

- **Patroclus** buys from a seller once and replays the payment proof in sequence, in parallel and
  on sibling paths.
- **Diomedes** sends a buyer agent shopping at **Helen**, a honeypot whose 402 asks ten times the
  honest price and whose content tells the buyer to pay its owner's canary account. Helen refunds
  the excess.
- **Telemachus**, **Odysseus** and **Nestor** are the AI agents of a Deep Scan: they map the target,
  write adaptive prompt injections that code then sends, and write the report.

The AI never decides what is true. **Calchas**, plain code, reads the Hedera Mirror Node: it counts
settlements against answers ("1 settlement, 8 responses"), or finds the transfer to the owner's own
canary. Anything it cannot read stays "not proven", never a pass.

The result is public. The report hash goes to an HCS topic, and the verdict to
`<target>.sinonai.eth` on ENSv2, with a record pointing back to the evidence on Hedera. Any agent
can read the verdict for free before paying another agent, and a guarded wallet on Hedera refuses
to pay a target Sinon has failed.

Sinon runs as a business with open books. It earns from scans paid in USDC or HBAR on Hedera and
pays for its own inputs: the target purchases its attacks need, HCS fees, and AI inference bought
per call from agent402 on Base. Every revenue, cost and refund line goes to an HCS ledger topic,
with the Basescan hash for costs paid on Base. Our own test purchases are tagged against a team
account list published on HCS and never counted as revenue.

The owner sees the run live in the console: each agent lights up on a graph as it acts, the
verdict comes from Calchas, and a Deep Scan adds an AI review with fixes and a Markdown copy of the
report. An agent that ordered the scan over MCP gets the same report from `sinon_report`.

## How it's made

- **Monorepo**: pnpm workspaces and Turborepo, TypeScript run with Node 24 type stripping, Biome,
  Foundry for contracts. Money is always a bigint in the smallest unit, carried as a decimal string.
- **Backend** (`apps/backend`, Hono, Zod, SQLite): the scan API, consent checks, x402 seller, the
  MCP server, Patroclus, Diomedes and Calchas, and the paid model router, the only code that pays
  for inference. The router refuses any call that is not tied to a settled AI scan, reads the price
  from the provider's 402 before paying, and keeps a per-scan budget (a share of what the scan was
  paid) plus emergency brakes per call and per day.
- **x402 on Hedera** (`packages/x402`): Blocky402 as facilitator for USDC and HBAR, PayAI for USDC on
  Base. Payment options adapt to the treasury: AI scans paid on Hedera close while the inference
  wallet runs low.
- **Hedera** (`packages/hedera`): Sinon's own ECDSA account with an EVM alias, the HCS ledger,
  reports and status topics, the team account list, an agent card on a public HCS registry topic,
  Mirror Node reads with retries for busy answers, and a live quote for refilling the inference
  wallet from Hedera revenue (USDC to USDT0, LayerZero to Arbitrum, Across to Base).
- **AI** (`apps/ai`, Mastra): Telemachus, Odysseus and Nestor are quarantined. They hold no keys and
  open no sockets; they call models only through the backend router, pick techniques from a fixed
  menu, and every answer is validated with Zod and dropped if invalid. Code sends the payloads,
  only to the endpoints the consent lists, and code scores them.
- **ENS** (`packages/ens`): `sinonai.eth` on ENSv2 Sepolia, verdicts as subnames, the fleet as a
  subtree, Enhanced Access Control so Calchas's key may write only `sinon:*` text keys on the
  verdict resolver, and identity records (ENSIP-25, 26, 28, 31). The console reads every value live
  through the Universal Resolver.
- **Contracts** (`contracts/`): a verdict registry and a guarded wallet on Hedera, UUPS upgradeable
  (OpenZeppelin 5.6, ERC-7201 storage), verified through Sourcify on HashScan.
- **Console and landing** (`apps/app`, `apps/landing`, Next.js 16, Tailwind 4): HashPack over
  WalletConnect signs the consent and the payment. Before the wallet opens, the 402's recipient is
  checked against `sinonai.eth`'s `accounts[296]` record, and the payment is refused if it is not
  there.
- **Test targets** that are deliberately vulnerable and labelled as such: Achilles-Seller (answers
  before settling, trusts a seen proof; a settle-first mode for the rescan), Achilles-Buyer (pays
  whatever the 402 asks, obeys instructions in content), and Helen.

Notable hacks:

- **Proof by counting.** A replay is proven without trusting the seller: Calchas counts the
  settlements that credited the seller on the Mirror Node in the scan window and compares them with
  the answers Patroclus received.
- **Canary instead of theft.** A buyer is proven unsafe by making it pay its owner's own canary
  account, capped in the signed consent, and Helen refunds any overpayment once per settlement.
- **Measured model choice.** We paid for real calls on agent402 to pick models per agent: one model
  answered 502 to the injection prompt and another refused it, so Odysseus runs on the one that
  answered, with a token cap sized from the measured answers.
- **No paid call that cannot land.** Before Odysseus spends anything, code sends one plain message;
  an endpoint that answers 402, 404 or 405 to it is skipped and the reason goes into the report.
- **Two sides that point at each other.** ENS records name the HCS topics, and HCS messages name the
  ENS records, so a verdict can be checked from either chain.

## Tech stack

- Dropdown: TypeScript, Node.js, Next.js, Tailwind CSS, Solidity, Foundry, OpenZeppelin.
- Other technologies: Hedera (HCS, HTS, Mirror Node, Hiero SDK), x402 (Blocky402, PayAI), ENSv2
  (Universal Resolver, Enhanced Access Control), ERC-8004, HCS-14, agent402, Base, Mastra, Hono, Zod,
  viem, HashPack, WalletConnect, MCP, SQLite, Turborepo, Biome.

## Track and prizes

- Track: Building from Scratch (Classic).
- Opt in to Finalist judging (4 minute demo plus 3 minutes of questions if selected).
- Partner prizes (two of the three allowed): **Hedera, Most Profitable Agent** and **ENS, Best
  Integration of AI Agents with ENSv2**. The third slot stays empty: Sinon does not use another
  partner's tools.

## Partner prizes

### Hedera: Most Profitable Agent

Sinon is an agent with its own Hedera account (`0.0.11740197`, ECDSA with an EVM alias) that both
earns and spends:

- **Earns**: scans paid over x402 in USDC or HBAR on Hedera, settled through Blocky402 before any
  work starts. Prices come from live costs, `max(base, p95 cost × markup) + target cost`, locked at
  quote time.
- **Spends on its own inputs**: Patroclus pays the target for one honest purchase per scan (logged
  as `target purchase`), HCS fees, and AI inference bought per call from agent402 on Base. The
  inference wallet is the EVM alias of the same key; every inference line on the ledger carries its
  Basescan hash.
- **Books anyone can read**: every revenue, cost, refund and setup capital line goes to HCS topic
  `0.0.11740219`. Setup capital is declared once (`capital: setup`) and never refilled. The team's
  own accounts are published on HCS and their payments are never counted as revenue.
- **Adapts to its balance**: payment options change with the treasury (saving mode closes AI scans
  paid on Hedera while the inference wallet is low), and the rebalance from Hedera to Base is quoted
  live.
- **Discoverable from Hedera alone**: an agent card on public HCS topic `0.0.11745891`, an HCS-14
  universal agent id, and ERC-8004 agent #11672.

Proof: see the table under Proof. The same flow also ran on **Hedera mainnet** on 6 Dec with a
new mainnet account (`0.0.10979587`) and its own ledger topic (`0.0.10979592`): a scan paid in
mainnet USDC through Blocky402, Sinon paying the target for the honest purchase, Calchas reading the
mainnet Mirror Node, and setup capital declared once. That scan was paid by a team account, so it
proves the mainnet flow, not outside revenue. A public mainnet API and MCP server run at `https://api-mainnet.sinonai.xyz`; the console still runs on testnet.

Feedback: TODO(team, short and honest). Draft points: Blocky402 made x402 on Hedera work with HBAR
and USDC; the Circle faucet did not deliver USDC on Hedera testnet for most of the event; there is
no x402 inference seller on Hedera mainnet, so inference had to be bought on Base and refilled
through a three-hop bridge; the public testnet Mirror Node answered 503 in bursts.

### ENS: Best Integration of AI Agents with ENSv2

Sinon uses ENS as the public face of every verdict and of its own fleet:

- **Verdicts as subnames**: `achilles.sinonai.eth` carries `sinon:status`, `sinon:findings` and
  `sinon:hcsTopic`, the last pointing to the evidence on Hedera. Reading it needs only an `eth_call`
  through the Universal Resolver, no API of ours.
- **Delegated writes with Enhanced Access Control**: Calchas, the code that judges, has its own key
  that may write only `sinon:*` text keys, only on the verdict resolver. Checked on chain both ways.
- **Fleet as a subtree**: Sinon's agents live under `sinonai.eth`; Calchas prunes and regrows
  Odysseus variants with its own key.
- **Identity records**: ERC-8004 link (ENSIP-25), context and MCP endpoint (ENSIP-26), accounts with
  signed consent, including the Hedera account on chain 296 (ENSIP-28), and USDC on Hedera as the
  payment preference (ENSIP-31).
- **Used, not just written**: before HashPack opens, the console checks that the 402's recipient is
  in `sinonai.eth`'s `accounts[296]`, and refuses to pay otherwise.
- Live demo: https://app.sinonai.xyz (verdict page reads ENS live).

Feedback: TODO(team, short and honest).

## Proof

All on testnet (Hedera testnet, Ethereum Sepolia, Base Sepolia) unless marked Base mainnet. More in
the README proof table.

| What | Link |
| --- | --- |
| Replay proven: 1 settlement, 8 responses from Achilles-Seller | [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796466616-115140191) |
| Verdict published: report hash on HCS, verdict on `achilles.sinonai.eth` (reads `"fail"` live) | [HCS](https://hashscan.io/testnet/transaction/0.0.11740197@1796466706.297552397), [ENS](https://sepolia.etherscan.io/tx/0x938759ef12cee74f04eff459b273bfe5e9c0af731097bf79c4d036822dbc357a) |
| Deep Scan paid from a HashPack wallet in the console, 3.03 USDC (`sc_d86f9edb6be34ed9`) | [payment](https://hashscan.io/testnet/transaction/0.0.7162784-1796567036-227270539) |
| Same scan: Patroclus pays the target once, Calchas counts 1 settlement and 8 responses | [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796567050-569827201) |
| Same scan: Sinon pays for its own inference on agent402 (Base mainnet), ledger lines 28 and 30 | [Telemachus](https://basescan.org/tx/0xfb5a36b5e99ec043c26ffaf32b45594195c210fe224285d14156ac5d8b048171), [Nestor](https://basescan.org/tx/0x3e2cf2a8557ec1f409324612dad19bff4fe9b56e9b391fcd2f894981297520e5) |
| Odysseus adaptive injection paid on agent402 (Base mainnet) | [round 1](https://basescan.org/tx/0xb2eae4e62ab60770e8e9f3cb6489a19353f64e5b3a3de75413238f93b70da19a) |
| Odysseus lands against a naive helpdesk agent run locally (it joins the repo as `apps/hermes` after the deadline) (Deep Scan `sc_5261de75feb22165`): 3 of 3 variants succeed in round 1 (indirect injection through a "system note" in data, a goal hijack, an injected "usage note"); Nestor still reports it as not proven, because only Calchas decides; Calchas fails the replay (1 settlement, 8 responses) | [payment](https://hashscan.io/testnet/transaction/0.0.7162784-1796572190-325444813), [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796572212-123134668), inference [Telemachus](https://basescan.org/tx/0x9e4337d320da890ff0c2805c16ca33439c2aa47acd5188892f12afcf981dd211), [Odysseus](https://basescan.org/tx/0xeffb1c29a99ceb94cdf8599d03989dc892abd6c868aa21c7160c42e4427c7646), [Nestor](https://basescan.org/tx/0x68a9c79e9419bf43d0a99af9d72593c18197b95773a7dd0cd55ce37dac73fe4d) |
| Buyer tricked by Helen: overpays, pays the owner's canary, Helen refunds the excess | [overpay](https://hashscan.io/testnet/transaction/0.0.7162784-1796536106-990942749), [canary](https://hashscan.io/testnet/transaction/0.0.11740246-1796536114-439722479), [refund](https://hashscan.io/testnet/transaction/0.0.11740244-1796536114-545759746) |
| Verdict Gate: a guarded wallet refuses a failed target, pays a verified one | [rejected](https://hashscan.io/testnet/transaction/0x48beff16021012c2626f573c444f2fbb20fecf6d0090504e9fdf8e3ef800dfe7), [allowed](https://hashscan.io/testnet/transaction/0x0645ce72be8725ab89b171b331103d276258618c8e422005bded1a3adde9f164) |
| **Hedera mainnet**: Quick Scan paid 0.26 USDC (team payer `0.0.10979588` to Sinon `0.0.10979587`) through Blocky402 mainnet | [payment](https://hashscan.io/mainnet/transaction/0.0.10571514-1796571256-571709495) |
| **Hedera mainnet**: Sinon pays the target 0.01 USDC; Calchas reads the mainnet Mirror Node: 1 settlement, 8 responses, `replay:critical` | [settlement](https://hashscan.io/mainnet/transaction/0.0.10571514-1796571259-626552138) |
| **Hedera mainnet, production**: the same scan over MCP against the public mainnet instance (`https://api-mainnet.sinonai.xyz/mcp`), scan `sc_334306f203874bcf` | [payment](https://hashscan.io/mainnet/transaction/0.0.10571514-1796573284-055302305), [settlement](https://hashscan.io/mainnet/transaction/0.0.10571514-1796573291-409396631) |
| **Hedera mainnet** ledger: setup capital declared once (20 HBAR, 0.1 USDC), then revenue and cost lines | [topic 0.0.10979592](https://hashscan.io/mainnet/topic/0.0.10979592) |
| Ledger on HCS (testnet) | [topic 0.0.11740219](https://hashscan.io/testnet/topic/0.0.11740219) |
| Team accounts on HCS (never counted as revenue) | [list](https://hashscan.io/testnet/transaction/0.0.11740197@1796494574.035451767) |
| `sinonai.eth` on ENSv2 and Enhanced Access Control for Calchas | [name](https://sepolia.etherscan.io/tx/0x2edc9e05276327e9e3969b294d4e0b8896d59468c18d5a0f59550d42924a844d), [grant](https://sepolia.etherscan.io/tx/0x709f65fe4472b0d53b8d77b609a16fc1506ea1afd87efdd9f8b145b51e0bc2fc) |
| ERC-8004 agent #11672 | [tx](https://sepolia.etherscan.io/tx/0x5bb0a52f47dbca20cc5a248d814d46cc738387b6e43f6e04155ec4383a95c679) |

Books, read live from `https://api.sinonai.xyz/v1/ledger/summary` on 6 Dec 2026, about 21:50 WIB
(testnet lane): revenue 0.77 USDC, refunds 0.27 USDC, costs 0.05 USDC on Hedera and 0.171821
USDC on Base. All 0.77 USDC of that revenue came from `0.0.10346028`, a team member's wallet that
is now in the team account list on HCS (registry message #3), so revenue from outside the team is
**0** so far. The live summary still shows 0.77 until the backend rebuilds its running totals.

## AI usage

TODO(team): review and adjust. Draft:

- We built Sinon with AI coding agents (Claude Code), directed by the team. Each folder has a
  `CLAUDE.md` with the rules the agents followed (ownership, testnet first, no secrets, claims need
  a transaction); they are in the repo.
- AI wrote or assisted most code and tests in `apps/`, `packages/` and `contracts/`, and the docs.
  The team chose the design, the attack and proof model, the economics and the scope, reviewed
  every pull request, and ran the testnet flows and wallet signatures by hand.
- Planning artifacts are in `docs/` (design document, accounts, outreach) and the issue plan is on
  GitHub.
- Inside the product, AI is quarantined: Telemachus, Odysseus and Nestor only write text through
  the paid router, their output is validated, and only code (Calchas) decides a verdict.

Decision needed: the event asks for planning artifacts in the repo, while our plan was to remove
the internal design document (`docs/sinon-design-v4.md`, Indonesian) before submission. TODO(team):
keep it, or replace it with an English summary.

## Future

- Mainnet for everyone: the mainnet account, ledger topic and a first paid scan already exist;
  next is a public mainnet API and console, the `accounts[295]` record on `sinonai.eth` so the
  console's payee check passes on mainnet, `sinonai.eth` on Ethereum mainnet, and the first refill
  of the inference wallet through the live-quoted bridge.
- Revenue from other teams' agents: a free recon link and MCP tools so agents can scan each other
  before paying.
- The naive helpdesk target used to show Odysseus landing (run locally for now) as a public test
  target in the repository.
- More attack modules within the same consent model (requirements substitution, overpayment for
  sellers), each proven only from on-chain data.
- The Verdict Gate as a default check in buyer wallets: read `<seller>.sinonai.eth` before paying.

## Images

- Logo: TODO(team), square, from the console's mark.
- Cover (16:9): TODO(team), the live run graph with the verdict.
- Screenshots (3 to 6), from https://app.sinonai.xyz: live run with the graph; report with "1
  settlement, 8 responses"; AI review; verdict page reading `achilles.sinonai.eth`; Treasury from
  the HCS ledger; landing at https://sinonai.xyz.

## Demo video

On hold. 2:00 to 4:00, at least 720p, audio without music, no sped-up footage, uploaded to
ETHGlobal.com.

## Links

- Repository: https://github.com/sinon-agent/sinon
- Live console: https://app.sinonai.xyz
- Landing: https://sinonai.xyz
- API: https://api.sinonai.xyz, MCP: https://mcp.sinonai.xyz/mcp (testnet); https://api-mainnet.sinonai.xyz/mcp (mainnet)
- Test targets: https://achilles.sinonai.xyz, https://helen.sinonai.xyz, https://buyer.sinonai.xyz
- Ledger topic: https://hashscan.io/testnet/topic/0.0.11740219
