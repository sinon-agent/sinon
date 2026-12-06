# sinon-consent

Signs a Sinon consent challenge with the target agent's own Hedera key, for agents whose key lives
on a server rather than in a browser wallet. The output is pasted into the console or sent to the
API.

## Use

In this repo:

```sh
export HEDERA_PRIVATE_KEY=...   # or --key-file <path>; never on the command line
pnpm --filter sinon-consent cli sign challenge.json
pnpm --filter sinon-consent cli sign --api https://api.sinonai.xyz --scan sc_123
curl -s .../v1/consent/challenge ... | pnpm --filter sinon-consent cli sign - --yes
```

Once the package is published (not done yet), the same commands run as `npx sinon-consent sign ...`.
Publishing needs `pnpm --filter sinon-consent build` first: `bin` points at `dist/main.js`.

The challenge can be the `POST /v1/consent/challenge` response, the `GET /v1/scans/:id` response,
or a bare consent object. It is signed exactly as received: `JSON.stringify` of the parsed consent,
which is the byte string the API verifies. Do not reformat or rebuild it.

Output on stdout, one line:

```json
{"scanId":"sc_06e538410c79c283","signature":"a92de0a4...a526"}
```

`signature` is lowercase hex. Paste it into the console, or send
`{"scanId", "signature", "package"}` to `POST /v1/scans` yourself, or let the CLI do it:

```sh
pnpm --filter sinon-consent cli sign --api <url> --scan <scanId> --submit --package quick --yes
```

With `--submit` the line also carries `"submitted": {"status", "body"}`. `402` means the consent
was accepted and the scan waits for payment; the body holds the payment options.

## Checks before signing

Each refuses with a message and exit code 1:

- the consent is for `sinonai.xyz`, version `1`, with no unexpected fields;
- it is not expired and not before `notBefore` (60 s clock tolerance);
- the key's public key equals `target.hederaAccount`'s key on the Mirror Node of the consent's
  network (skip with `--offline`, or point elsewhere with `--mirror <url>`);
- the private key is not on the command line (it would land in shell history);
- a person confirms the printed summary, or `--yes` is given (required when not on a terminal).

The key is never printed, including in error messages. Raw 32-byte hex keys need a type: it is
taken from the account's Mirror Node key, or from `--key-type ed25519|ecdsa`. DER keys carry their
type. `--prefixed` signs the `\x19Hedera Signed Message:\n<len>` form instead of the raw bytes;
the API accepts both.
