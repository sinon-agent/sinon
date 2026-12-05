// HashPack (or any Hedera wallet) over WalletConnect. Loaded only on the scan page: the wallet
// libraries are large, so every import here is dynamic.
//
// The wallet signs two things: the consent message (its bytes, as the backend serves them) and the
// x402 payment, a USDC transfer the facilitator completes and pays the fee for. Nothing is sent to
// the network from the browser.

import type { DAppConnector } from "@hashgraph/hedera-wallet-connect/dist/lib/dapp/index.js";
import type { Transaction } from "@hiero-ledger/sdk";
import type { PaymentRequired } from "@x402/core/types";

export type HederaNetwork = "hedera:testnet" | "hedera:mainnet";

export const NETWORK: HederaNetwork =
  process.env.NEXT_PUBLIC_HEDERA_NETWORK === "mainnet" ? "hedera:mainnet" : "hedera:testnet";
const LEDGER = NETWORK === "hedera:mainnet" ? "mainnet" : "testnet";
const PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "";

/** Whether the console can offer a wallet at all. */
export const walletConfigured = PROJECT_ID.length > 0;

/** The node every payment is frozen for: the wallet signs one body, so the transfer names one node. */
const NODE = "0.0.3";

let pending: Promise<DAppConnector> | null = null;

function connector(): Promise<DAppConnector> {
  pending ??= (async () => {
    const [{ DAppConnector }, shared, { LedgerId }] = await Promise.all([
      import("@hashgraph/hedera-wallet-connect/dist/lib/dapp/index.js"),
      import("@hashgraph/hedera-wallet-connect/dist/lib/shared/index.js"),
      import("@hiero-ledger/sdk"),
    ]);
    const c = new DAppConnector(
      {
        name: "Sinon",
        description: "Automated red team for AI agents that hold money.",
        url: location.origin,
        icons: [`${location.origin}/sinon-mark.svg`],
      },
      LedgerId.fromString(LEDGER),
      PROJECT_ID,
      Object.values(shared.HederaJsonRpcMethod),
      [shared.HederaSessionEvent.ChainChanged, shared.HederaSessionEvent.AccountsChanged],
      [NETWORK === "hedera:mainnet" ? shared.HederaChainId.Mainnet : shared.HederaChainId.Testnet],
    );
    await c.init({ logger: "error" });
    // The QR modal in the console's colours: dark, square, red accent.
    c.walletConnectModal.setTheme({
      themeMode: "dark",
      themeVariables: {
        "--wcm-accent-color": "#f2120b",
        "--wcm-accent-fill-color": "#0a0a0b",
        "--wcm-background-color": "#f2120b",
        "--wcm-background-border-radius": "0px",
        "--wcm-container-border-radius": "0px",
        "--wcm-button-border-radius": "0px",
        "--wcm-secondary-button-border-radius": "0px",
        "--wcm-font-family": '"Geist Mono", ui-monospace, monospace',
        "--wcm-z-index": "100",
      },
    });
    return c;
  })().catch((err) => {
    pending = null;
    throw err;
  });
  return pending;
}

const accountOf = (c: DAppConnector) => c.signers.at(-1)?.getAccountId().toString() ?? null;

/** The account of a session restored from an earlier visit, if any. */
export async function restore(): Promise<string | null> {
  if (!walletConfigured) return null;
  return accountOf(await connector());
}

/** Opens the wallet: the HashPack extension when it is installed, otherwise a QR code. */
export async function connect(): Promise<string> {
  const c = await connector();
  // Extensions answer the connector's probe shortly after init.
  await new Promise((r) => setTimeout(r, 400));
  const ext = c.extensions.find((e) => e.available && /hashpack/i.test(e.name ?? ""));
  if (ext) await c.connectExtension(ext.id);
  else await c.openModal(undefined, true);
  const account = accountOf(c);
  if (!account) throw new Error("The wallet connected without an account.");
  return account;
}

export async function disconnect(): Promise<void> {
  const c = await connector();
  await c.disconnectAll().catch(() => {});
}

const signerId = (account: string) => `${NETWORK}:${account}`;

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Signs a message with the account key and returns the raw signature as hex. */
export async function signMessage(account: string, message: string): Promise<string> {
  const c = await connector();
  const { base64StringToSignatureMap } = await import(
    "@hashgraph/hedera-wallet-connect/dist/lib/shared/index.js"
  );
  const res = (await c.signMessage({ signerAccountId: signerId(account), message })) as unknown as {
    signatureMap?: string;
    result?: { signatureMap?: string };
  };
  const map = res.signatureMap ?? res.result?.signatureMap;
  if (!map) throw new Error("The wallet returned no signature.");
  const pair = base64StringToSignatureMap(map).sigPair?.[0];
  const sig = pair?.ECDSASecp256k1 ?? pair?.ed25519;
  if (!sig?.length) throw new Error("The wallet returned an empty signature.");
  return toHex(sig);
}

/**
 * The x402 `PAYMENT-SIGNATURE` header for a 402 answer, signed in the wallet. `maxAmount` caps the
 * payment at the price the owner was shown: a 402 asking for more is refused before the wallet
 * opens. `checkPayTo` runs on the recipient before anything is built or signed; it throws to refuse.
 */
export async function paymentHeader(
  account: string,
  required: PaymentRequired,
  maxAmount: string,
  checkPayTo: (payTo: string, network: string) => Promise<void>,
): Promise<string> {
  const c = await connector();
  const [sdk, { x402Client }, { encodePaymentSignatureHeader }, { ExactHederaScheme }, hedera] =
    await Promise.all([
      import("@hiero-ledger/sdk"),
      import("@x402/core/client"),
      import("@x402/core/http"),
      import("@x402/hedera/exact/client"),
      import("@x402/hedera"),
    ]);

  const scheme = new ExactHederaScheme({
    accountId: account,
    async createPartiallySignedTransferTransaction(req) {
      const feePayer = req.extra?.feePayer;
      if (typeof feePayer !== "string") throw new Error("The 402 names no fee payer.");
      await checkPayTo(req.payTo, req.network);
      const amount = BigInt(req.amount);
      if (amount <= 0n) throw new Error("The 402 asks for a zero amount.");
      const me = sdk.AccountId.fromString(account);
      const payTo = sdk.AccountId.fromString(req.payTo);
      const tx = new sdk.TransferTransaction();
      if (hedera.isHbarAsset(req.asset)) {
        tx.addHbarTransfer(me, sdk.Hbar.fromTinybars((-amount).toString()));
        tx.addHbarTransfer(payTo, sdk.Hbar.fromTinybars(amount.toString()));
      } else {
        const token = sdk.TokenId.fromString(req.asset);
        tx.addTokenTransfer(token, me, -amount);
        tx.addTokenTransfer(token, payTo, amount);
      }
      tx.setTransactionId(sdk.TransactionId.generate(sdk.AccountId.fromString(feePayer)));
      tx.setNodeAccountIds([sdk.AccountId.fromString(NODE)]);
      tx.freeze();
      const signed = (await c.signTransaction({
        signerAccountId: signerId(account),
        transactionBody: tx,
      })) as Transaction;
      return btoa(String.fromCharCode(...signed.toBytes()));
    },
  });

  const client = new x402Client()
    .register(NETWORK, scheme)
    .setSpendControls({ maxAmountPerPayment: maxAmount });
  const payload = await client.createPaymentPayload(required);
  return encodePaymentSignatureHeader(payload);
}
