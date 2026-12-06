# Sinon

An automated red team for AI agents that hold money. Sinon attacks an agent its owner has
consented to, proves the finding onchain (one settlement on HashScan, N responses served; or a
transfer to the owner's own canary), and publishes the verdict as an ENS subname that anyone can
read before paying that agent. Slogan: **"AI finds the attack. Code proves it."**

Built for ETHGlobal Agentic Markets (Hedera "Most Profitable Agent", ENS "Best Integration of AI
Agents with ENSv2"). Submission deadline **Mon 7 Dec 2026, 00:00 WIB**; feature freeze Sun 6 Dec
20:00 WIB. `docs/sinon-design-v4.md` is the source of truth for scope; read it before proposing
anything.

## Rules that are never broken

1. **No commit, push, merge, deploy or PR without Axel's approval, every time.** Approval for one
   action does not carry to the next.
2. **Never name an external product as Sinon's reference or inspiration**, in commit messages, PR
   titles or bodies, branch names, code, comments, docs or UI copy. Describe the idea in our own
   words. `scripts/check-banned-words.sh` enforces this in the pre-commit and commit-msg hooks and
   in CI; do not bypass it with `--no-verify`.
3. **Classic track: everything here is built after 4 Dec 2026, 00:00 WIB.** Nothing made before
   that (designs, prototypes, code) enters the repo.
4. **No secrets in the repo.** Only `.env.example` files are committed.
5. **Claims need data seen in this session** (test output, tx on HashScan/Basescan, Mirror Node
   response). If it was not seen, write "not proven yet".
6. **English only in the repo**: code, comments, docs, commit messages, PRs, issues and UI copy.
   One exception: `docs/sinon-design-v4.md` is the team's internal design doc in Indonesian. It is
   removed from the tree before submission (see `docs/CLAUDE.md`).
7. **Small commits.** One logical change per commit, conventional and scoped (see "Workspace").
   Never batch a day of work into one commit; the event can disqualify large single commits.

8. **Testnet first, then mainnet.** Every flow is proven end to end on testnet (Hedera testnet,
   Base Sepolia, ENS Sepolia) and the proof (tx links) is in the PR before the same flow touches
   mainnet. Paid inference (agent402) only exists on Base mainnet, so on testnet the AI agents run
   against the dev model setting and are marked "dev, not counted" in the ledger.

## Plans are open

The design doc, the issue plan and Axel's recommendations (prices, ratios, scope, priorities) are a
starting point, not a contract. Dimas and Izhar can challenge, change or add to any of them: open an
issue or comment on the existing one with the reason, and the owner of that area decides with Axel.
Update `docs/` when a decision changes so the docs never drift from the code.

## Who owns what

| Area | Owner | Stack |
| --- | --- | --- |
| `contracts/`, `packages/x402`, `packages/hedera`, `packages/ens`, `packages/consent-cli` | Axel (`Lexirieru`) | Foundry, OpenZeppelin 5.6 upgradeable, x402, Hedera, ENSv2 |
| `apps/backend`, `apps/ai`, `packages/shared` | Dimas (`dimasriat`) | Hono, Mastra, Zod |
| `apps/app`, `apps/landing` | Izhar (`izhharfarhan`) | Next.js 16, Tailwind 4 |

A gap in someone else's area is raised with them, not patched from yours.

## Shape of the system

```
apps/landing (sinonai.xyz)      apps/app (app.sinonai.xyz, console + live graph)
                 \                  /  REST + SSE
                  v                v
            apps/backend (api.sinonai.xyz, mcp.sinonai.xyz)
            Ajax consent · x402 seller · scans · SSE · MCP · Palamedes · Calchas
            paid model router (the only code that pays for inference)
                  |            \
                  |             apps/ai (Mastra): Agamemnon workflow + Telemachus,
                  |             Odysseus, Nestor. Holds no keys; calls models through
                  |             the backend router.
                  v
   Hedera (x402 via Blocky402, HCS ledger, Mirror Node)   Base (agent402 inference, PayAI)
   ENS Sepolia (verdicts) / mainnet (sinonai.eth)        contracts/ (UUPS, verified)
```

## Rules that hold everywhere

- **Money is bigint in the smallest unit**, carried as decimal strings (`AtomicAmount` in
  `@sinon/shared`). Never floats.
- **Free paths never call a paid model.** Recon, quote, status, report, verdict reads and the free
  rescan run on code only. The model router refuses any call that does not carry the `scanId` of a
  settled scan whose package is in `AI_PACKAGES`. A test with a router that throws guards this.
- **AI is quarantined.** Telemachus, Odysseus and Nestor have no keys, no payment tools and no
  network of their own. Their output is validated with Zod and dropped if invalid. They pick from a
  fixed menu of actions; code executes.
- **Only Calchas decides a finding is proven**, from Mirror Node data or response counts. A model
  never judges success.
- **No hardcoded dollar thresholds.** Config holds ratios; thresholds are computed live from the
  ledger and from quotes. Protocol values (fees, prices, limits) are read live.
- **Every payment is upfront**: settle first, then run the job.
- **Every cost and revenue line goes to the HCS ledger**, including Base inference with its
  Basescan hash. `LedgerEntry` in `@sinon/shared` is the schema.
- **A receipt is not success.** Read back the state the transaction was meant to change.
- **An unread figure is a dash, never a zero.**

## Contracts

- **Every contract is upgradeable** (UUPS via `SinonUpgradeable`, OpenZeppelin upgradeable 5.6,
  ERC-7201 namespaced storage, initializers locked in the constructor, upgrades gated by
  `UPGRADER_ROLE` held by the team multisig).
- **Every deployed contract is verified** before its address is published (HashScan via Sourcify on
  Hedera, Etherscan on Sepolia, mainnet and Base). See `contracts/CLAUDE.md`.

## Workspace

pnpm workspaces + Turborepo. Biome lints the whole repo from the root; the husky pre-commit hook
runs the banned-name check, then `biome check --staged --write`, then `forge fmt` for staged
Solidity.

```sh
pnpm install
pnpm contracts:deps   # restores contracts/lib (not committed)
pnpm lint             # biome
pnpm typecheck        # turbo, every workspace
pnpm test             # turbo
pnpm check:words      # banned names in tracked files and history
cd contracts && forge build && forge test && forge fmt --check
```

Commits are small, frequent, from your own account, and conventional, scoped by area:
`feat(backend): ...`, `fix(contracts): ...`, `docs: ...`. One topic per branch and PR. The event
can disqualify large single commits.

AI assistance is allowed and must be attributed: note it in the README "AI usage" section.

## Per-directory notes

| | |
| --- | --- |
| `contracts/CLAUDE.md` | upgradeable pattern, deploy and verify |
| `apps/backend/CLAUDE.md` | routes, payments, ledger, model router |
| `apps/ai/CLAUDE.md` | Mastra workflow and the quarantined agents |
| `apps/app/CLAUDE.md` | console, live graph, verdict, treasury |
| `apps/landing/CLAUDE.md` | marketing page |
| `apps/achilles/CLAUDE.md` | vulnerable demo seller (replay target) |
| `apps/helen/CLAUDE.md` | honeypot seller for buyer scans, refunds the excess |
| `apps/achilles-buyer/CLAUDE.md` | naive demo buyer agent (overpay target) |
| `apps/status/CLAUDE.md` | public status page and its HCS history |
| `packages/shared/CLAUDE.md` | schemas every app shares |
| `packages/x402/CLAUDE.md` | seller and buyer, facilitators, spend guards |
| `packages/hedera/CLAUDE.md` | account, HCS topics, Mirror Node, rebalance |
| `packages/ens/CLAUDE.md` | resolvers, delegated verdict writes, live reads |
| `packages/consent-cli/CLAUDE.md` | `sinon-consent`: sign a consent with a server-held key |
| `packages/tsconfig/CLAUDE.md` | shared TypeScript config |
| `docs/CLAUDE.md` | planning artifacts |
| `scripts/CLAUDE.md` | banned-name guard, contract deps |
| `.github/CLAUDE.md` | CI |
