> Internal review report, 2026-12-04. Consolidated status: [../AUDIT.md](../AUDIT.md). Paths under `.tools/` refer to the reviewer's local scratch workspace and are not in the repository.

# Wrackline audit: web app and deploy/driver scripts

Scope: `apps/web` and the shell/Foundry scripts under `script/` and `origins/`, plus `.env.example`, `.gitignore`, CI and
the git history. Worktree `wt-dev`, branch `devtools-webapp` at `02b93ee`. No source file was modified.
Scratch artefacts are in `.tools/audit/web-scratch/`.

What was run:

- `npm run build -w @wrackline/web` passed. `cd apps/web && npx vitest run` gave 23 passed and 4 skipped (the 4 are live tests).
- Scratch tests (`web-scratch/audit.test.tsx`, `web-scratch/useasync.test.tsx`, run with
  `npx vitest run --config .tools/audit/web-scratch/vitest.config.mts` from `apps/web`) confirm
  W-01, W-02 and W-03. All 3 pass, which means each test reproduces the behaviour it describes.
- Headless Chromium against `dist` (`web-scratch/hosts.mjs`): the app loads no third-party scripts, sets no CSP, has
  `lang="en"`, every control has a label, the Net page has no live region, and there were no page errors. The only hosts
  contacted were the page's own origin, `lasna-rpc.rnk.dev` and `sepolia.base.org`.
- `npm audit`, the viem behaviour checks used in W-06 and W-08, a `cast` userinfo-URL check (X-01) and a scan of the full
  git history (X-14).

## Summary

| ID | Sev | Area | Title |
|---|---|---|---|
| W-01 | Medium | TxRunner / Freeze | Reviewed steps are not invalidated when the form changes, and the danger confirmation text follows the live form. Confirmed: a GLOBAL trip was sent while the checkbox said "this scope" |
| W-02 | Medium | useAsync / pages | After a stack or account switch, the previous data stays on screen and feeds the forms. If the new read fails, it stays indefinitely |
| W-03 | Low | Wallet flow | An account switch mid-run is not detected. The app simulates as A and sends `from: A` while the wallet has B selected (confirmed) |
| W-04 | Low | Wallet flow | The chain can change between `ensureChain` and `eth_sendTransaction`, and the sent tx is never checked after the fact. Addresses collide across chains in this deployment |
| W-05 | Low | Wallet flow | A step stuck pending for 3 min, or a sped-up/replaced tx, leads to a re-send that duplicates value top-ups, mints, deposits and obligations |
| W-06 | Low | Input parsing | `parseAddress` uses `strict: false`, so an address with a wrong checksum is accepted and silently re-checksummed |
| W-07 | Low | Review UX | The review shows amounts in raw base units (`1000000 units`, `500000000000000000 wei`) although the user typed token units |
| W-08 | Info | Input parsing | ETH/REACT inputs skip `parseAmount`. More than 18 decimals are rounded silently (`0.0000000000000000004` becomes `0n`) |
| W-09 | Low | CSP / hardening | No CSP and no frame-ancestors guidance. viem CCIP-read is enabled. `VITE_*` RPC URLs are public |
| W-10 | Info | Allowlist | Harness scope is correct (exactly `mint` and `emitWithdrawal`). The allowlist is a client-side self-check. The simulator checks only the selector |
| W-11 | Info | Accessibility | Step progress and errors are not announced (no live region). Errors are not tied to their inputs |
| W-12 | Info | Dependencies | No vulnerable package ships in the browser bundle. Dev-only vitest/tinypool advisories are critical. Only `window.ethereum` is used (no EIP-6963) |
| W-13 | Info | UX | A malformed commitment id gives the error "origin: pick one" |
| X-01 | Medium | deploy.sh | The `LOCAL_ANVIL` guard is a URL-prefix check. The documented "empty dev-account history" check does not exist, and the guard can be bypassed |
| X-02 | Medium | origins.sh | No chain-id check before signing with two keystores, and it blind-signs a digest returned by the RPC |
| X-03 | Medium | evidence.sh | A mock-origin run is reported as "REAL ORIGIN" unless `--mock` is passed. The hops are not bound to each other. No chain-id checks |
| X-04 | Low | deploy.sh | The output record is truncated at start and written incrementally. A partial failure leaves funded orphan contracts and there is no resume |
| X-05 | Low | deploy.sh | Read-back is narrower than the header claims, and `$(send …)` inside `log` escapes `set -e` |
| X-06 | Low | all scripts | Three RPC variable naming schemes. `.env.example` values are ignored by preflight, evidence and origins |
| X-07 | Low | secrets | One password file for both keystores, no location or permission check on it, keystores decrypted even for read-only commands, `*.env` not ignored |
| X-08 | Low | origins.sh | `timeout` around signing commands plus discarded forge stderr. A timeout after broadcast reports failure, and a re-run repeats txs |
| X-09 | Low | portability | Depends on GNU `timeout`, `sha256sum`, bash ≥ 4 `${v,,}` and unchecked `python3`. On stock macOS every check fails |
| X-10 | Low | verify-vendor.sh | Passes with zero manifest rows and does not detect unlisted files added to `vendor/` |
| X-11 | Info | scripts | Interpolation smells: Python source built from RPC output, unquoted env addresses in preflight, unsanitised label written to the tracked `txlog.md` |
| X-12 | Info | Foundry scripts | `DeployEmitter`/`EmitMock` have no chain-id guard. `Commit.s.sol` casts to `uint128`/`uint64` and truncates silently |
| X-13 | Info | CI | `foundry-toolchain@v1` and `setup-node@v4` are tag-pinned, not SHA-pinned, and the Foundry version is not pinned |
| X-14 | Info | git history | Secret scan is clean. Every 64-hex value was classified, and none is a private key except the public anvil key |

Verified as sound (no finding):

- No `dangerouslySetInnerHTML`, `innerHTML` or `eval` in `apps/web/src` or `packages/sdk/src`. On-chain strings are
  rendered as React text: finding messages, headlines, metrics, token `symbol()`, revert messages and wallet errors.
- Every `href` is a fixed explorer root plus an address or hash. The wallet-returned hash is checked with a regex
  (`wallet.ts:94`). `target="_blank"` links carry `rel="noreferrer"`.
- The tx sent is the same object that was simulated (`TxRunner.tsx:66` vs `:79`, same `to`, `data` and `value`).
  `chainId` and `value` are hex-encoded correctly (`wallet.ts:92`).
- Wallet errors 4001, 4100 and -32002 are handled. Approvals are exact amounts. Each step simulates only after the
  previous one is mined.
- `deploy.sh` checks the chain id of all three RPCs before signing. All of its expansions are quoted, auth is held in
  arrays, and no secret is printed.

---

## Web app findings

### W-01 · Medium · Reviewed steps go stale and the confirmation follows the live form

- **Where:** `apps/web/src/components/TxRunner.tsx:41-53` (steps built once in `review`), `:134-136` (checkbox shows
  `props.confirm`, computed on every render), `:144`. Example caller: `apps/web/src/pages/Freeze.tsx:134-163`, where
  `confirm` is derived from the live `which` state at `:160`.
- **Issue:** After **Review**, `steps` and `confirmed` are frozen, but every form field stays editable. Nothing clears the
  steps when an input changes. Danger confirmations are computed from the current form, not from the reviewed steps.
- **Reproduced** (`web-scratch/audit.test.tsx`, first test): on the real `FreezePage`, select GLOBAL, enter a reason,
  click Review, then switch the select back to "The demo vault's scope". The checkbox now reads "I understand this
  freezes **this scope**…". Tick it and send. The wallet receives `trip(GLOBAL_SCOPE, …)`. The step text still contains
  the SDK's "(GLOBAL: freezes EVERY guarded contract)" note, which is the only remaining signal.
- **Impact:** The user signs something other than what the form and the confirmation say. Here that is a GLOBAL freeze
  with no remote undo. The same staleness applies to every form: amount, beneficiary, creditor, key and minutes.
- **Fix:** Pick one.
  1. Give `TxRunner` an `inputsKey` prop (for example `JSON.stringify` of the inputs) and clear `steps`, `state` and
     `confirmed` whenever it changes.
  2. Make `confirm` a function of the built steps, `confirm?: (steps: PreparedTx[]) => string`, so the text describes what
     will be sent.
  3. Disable the form's inputs while `steps` exist.

  At minimum, in `TripForm` compute the confirmation from the scope captured at review time, and reset `confirmed` on
  any input change.

### W-02 · Medium · Previous stack's data is shown, and used, after a switch

- **Where:** `apps/web/src/lib/useAsync.ts:16-38` (data survives a deps change, and the error branch keeps `...s`).
  Consumers: `Release.tsx:37,85,91`, `Freeze.tsx:34-46,106`, `Net.tsx:42`.
- **Issue:** When `deps` change (stack select, account change), `data` from the old deps is returned until the new read
  succeeds. If that read fails, for example with a 429 from Base's public RPC, the old data is kept indefinitely next to
  "Could not read". Reproduced in `web-scratch/useasync.test.tsx`.
- **Impact:**
  - **Display:** The Freeze page can show the decision stack's "Open" badge and `OK` watch badge under the
    "Automatic detection" label. That contradicts the board's own rule that "unread is not healthy".
  - **Writes built from mixed data:**
    - Release `CommitForm` gets the new `gate={s.gate}` but the old stack's `origins`. A commit can lock tokens in a gate
      whose watch never watches that origin, so they stay locked until the reclaim timelock. The commit description
      shows neither the gate nor the origin contract.
    - The Release watch top-up uses the old stack's `d.watch.watch`.
    - The Freeze `MetricForm` default amount comes from the old diag.
- **Fix:** Store the deps key with the data, as `setState({ key, data })`, and return `data` only when the key matches the
  current deps. Alternatively reset `data` to `undefined` when deps change. Or render the page body with `key={stack}`
  and gate the forms on `!r.loading && !r.error`.

### W-03 · Low · Account switch mid-run is not detected

- **Where:** `TxRunner.tsx:56-79` (`account` captured when the button is clicked), `context.tsx:51` (the listener updates
  context but does not affect a running loop). Builders that embed the account: `Release.tsx:197` (default beneficiary),
  `Release.tsx:211-212` and `Net.tsx` VaultForm (mint recipient), `Freeze.tsx:181`.
- **Issue:** The simulation and `from` both use the account from when the run started. Nothing re-reads `eth_accounts`
  before `eth_sendTransaction`, and reviewed steps are not rebuilt on `accountsChanged`. Reproduced
  (`audit.test.tsx`, second test): the wallet switches to B during simulation, and the app sends
  `{from: A}` while the wallet's selected account is B.
- **Impact:** This depends on the wallet. MetaMask errors if `from` is not permitted. Some wallets ignore `from` and send
  from the selected account, which means a tx that was never simulated for that sender. Steps can also still target the
  previous account (mint to A, beneficiary A).
- **Fix:** Before each send, `const now = await readAccount(provider)` and abort if it differs from the simulated
  `from`. Keep a run-generation ref that `accountsChanged` and `chainChanged` increment, and stop the loop when it
  changes. Clear `steps` when `account` changes.

### W-04 · Low · Chain race, and no post-send match check

- **Where:** `TxRunner.tsx:77-79`, `wallet.ts:73-98`.
- **Issue:** The user can switch network in the wallet after `ensureChain` and before confirming. Safety then rests on
  the wallet enforcing the `chainId` field. MetaMask enforces it. Not every wallet does. After a hash comes back, the app
  polls only the intended chain and never compares the mined tx with the simulated one.
- **Context:** One deployer key was used on several chains, so the same address exists on different chains.
  `origins/deployments/live.env` shows `0x798f07d2…` as the saga origin's test USDC on Base Sepolia (its token variable) and as the live
  WracklineWatch on Lasna (`WATCH`). `0xab242cdf…` is the gate on Base Sepolia and the failure-demo watch on Lasna. A tx
  on the wrong chain therefore reaches a different contract. On these testnet contracts it would most likely revert.
- **Fix:** Re-read `eth_chainId` immediately before `eth_sendTransaction`. After the hash returns, call
  `clients[tx.chain].getTransaction({hash})` and assert that `from`, `to`, `input`, `value` and `chainId` equal the
  simulated values. If the tx is not found on the expected chain, say so explicitly. Do not report it only as "not mined".

### W-05 · Low · Stuck or replaced tx leads to duplicate sends on retry

- **Where:** `TxRunner.tsx:84-95`, together with `:61`. Only `success` steps are skipped.
- **Issue:** After 180 s of pending, the step is marked `failed` and the button allows a re-run. The re-run re-simulates
  against current state (the first tx is still pending) and sends again. The same happens when a wallet "speed up" or
  "cancel" replaces the hash, because the app watches only the original hash. Navigating away loses the run state.
- **Impact:** Duplicate value transfers: `depositTo` top-ups in REACT or ETH (`Funding.tsx`, `Release.tsx:220-223`),
  duplicate mints, deposits, and a duplicate `register` obligation in clearing, which is an economic duplicate.
- **Fix:** On retry of a step that has a hash, check that hash's status first and resume waiting if it is pending. Record
  the nonce from `sim.nonce` and treat `getTransactionCount(latest) > nonce` as "replaced/mined". Then look up the tx at
  that nonce, or tell the user. Require an explicit "send again anyway" for value-bearing steps.

### W-06 · Low · Address checksum not enforced

- **Where:** `apps/web/src/lib/format.ts:54`, `isAddress(t, { strict: false })`.
- **Issue:** With viem 2.58.8, `isAddress("0x85f3…3A44Fa3d0fC8", {strict:false})` returns `true` for a case-flipped
  (bad-checksum) address. The strict default returns `false`. The bad address is then silently re-checksummed by
  `getAddress`.
- **Impact:** A mistyped mixed-case beneficiary (`Release.tsx:197`), creditor (`Net.tsx` RegisterForm) or metric account
  is accepted. The checksum exists to catch exactly that typo.
- **Fix:** Use `isAddress(t)`, which keeps the strict default. It still accepts all-lowercase and all-uppercase input and
  rejects bad mixed-case. Use the error message "checksum does not match; re-copy the address".

### W-07 · Low · Review shows raw base units

- **Where:** SDK descriptions rendered at `TxRunner.tsx:119-120`, for example `packages/sdk/src/wrackline.ts:298,307`,
  `breaker.ts`/`clearing.ts` deposit and withdraw, and `harness.ts:34`.
- **Issue:** The user types "1" (test USDC, 6 decimals). The review says "Approve the gate to pull exactly 1000000 units"
  and "Lock 1000000 units". A top-up of 0.5 REACT shows "value 500000000000000000 wei".
- **Impact:** A factor-of-10^6 or 10^18 mistake is hard to spot before signing.
- **Fix:** Pass `{decimals, symbol}` to the runner, or format inside each page's builder, and render
  `fmtAmount(v, decimals) symbol (raw v)`. Show `value` in ether units next to wei.

### W-08 · Info · ETH/REACT amount parsing

- **Where:** `components/Funding.tsx:21-24` (`Number()` then `parseEther`), `pages/Release.tsx:221-222`.
- **Issue:** These inputs skip `parseAmount`. Fractions beyond 18 digits are rounded: `parseEther("0.0000000000000000004")`
  returns `0n`, which passes `Number(v) > 0` and builds a zero-value deposit. The 10 REACT cap uses floating point.
- **Fix:** Use `parseAmount(amount, 18, "amount")` and compare the cap as `bigint`.

### W-09 · Low · No CSP, framing and CCIP-read hardening

- **Where:** `apps/web/index.html` (no CSP), `packages/sdk/src/clients.ts:31-34` (viem default `ccipRead` is on; the
  `ccip-*.js` chunk ships in `dist`), `context.tsx:26-36`.
- **Issue:**
  - No Content-Security-Policy is set, and nothing tells hosts to send `frame-ancestors`. A wallet-connected dapp should
    not be frameable.
  - viem's CCIP-read makes the browser fetch URLs taken from `OffchainLookup` revert data during `call`. The targets are
    allowlisted, so this is defence in depth.
  - `VITE_WRACKLINE_RPC_*` values are compiled into the public bundle. A keyed RPC URL placed there leaks.
  - `.env.example` still lists `VITE_WRACKLINE_API`, which the app no longer reads.
- **Fix:** Add `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src https://ethereum-sepolia-rpc.publicnode.com https://sepolia.base.org https://lasna-rpc.rnk.dev; object-src 'none'; base-uri 'none'; form-action 'none'">`,
  and generate `connect-src` from the `VITE_*` overrides at build time. Document `frame-ancestors 'none'` or
  `X-Frame-Options: DENY` as a hosting header. Create the web clients with `ccipRead: false`. Note in `.env.example`
  that `VITE_*` values are public, and remove `VITE_WRACKLINE_API`.

### W-10 · Info · Harness allowlist scope

- **Where:** `apps/web/src/lib/harness.ts:17-28`.
- **Verified:** `webRules()` copies the SDK defaults without mutating them. It changes only the saga origin's test-USDC rule on
  Base Sepolia (adds `mint` and swaps the ABI to that token's ABI) and adds one rule, `emitWithdrawal` on the detection
  MetricEmitter on Sepolia. The SDK default policy (HTTP relay) still refuses `mint`.
- **Notes:**
  - The allowlist is a self-check over transactions the app builds itself. It is not a boundary against a modified
    bundle. The real boundary is the wallet prompt.
  - `emitWithdrawal` lets any visitor freeze the detection demo scope. That is by design, since it is open on-chain, and
    the UI asks for confirmation.
  - `simulateTransaction` (`packages/sdk/src/relay.ts:267-290`) checks only the 4-byte selector.
    `inspectSignedTransaction` also verifies that the calldata decodes. Mirroring that check is cheap.

### W-11 · Info · Accessibility basics

- **Status:** Every control is labelled (verified in Chromium), `lang="en"` is set, the page has an `h1/h2/h3` hierarchy,
  and badges carry text, so status is not shown by colour alone.
- **Gaps:**
  - The step status (`TxRunner.tsx:125-128`) changes through "Simulating…", "Confirm in your wallet…" and errors with no
    `aria-live`. Screen-reader users get no feedback.
  - `buildError` and the `.error` spans are not linked to their inputs (`aria-describedby`).
  - Focus is not moved to the step list after Review.
- **Fix:** Add `role="status" aria-live="polite"` on `.step-status` and `role="alert"` on build and run errors.

### W-12 · Info · Dependencies and wallet discovery

- **Runtime:** `npm audit --omit=dev` reports `ws` (through viem; Node WebSocket transport, not used with `http()` and
  not in the browser bundle), `zod` (through abitype, not exercised in the browser) and `@hono/node-server` (API
  package, out of this scope).
- **Dev-only:** `vitest` 3.2.7 pulls `tinypool` and `@vitest/mocker` with critical and moderate advisories. Upgrade
  vitest. They affect developers' and CI machines, not users.
- **Wallet discovery:** Only `window.ethereum` is used. With several extensions installed, whichever claims it wins. Add
  EIP-6963 discovery if multi-wallet users matter.
- **Build:** `sourcemap: true` publishes source maps. That is fine for an open-source app.

### W-13 · Info · Misleading lookup error

- **Where:** `Release.tsx:110-115`.
- **Issue:** With "I have the commitment id" selected and a malformed id, `origins[Number("id")]` is `undefined`, so the
  error reads "origin: pick one".
- **Fix:** When `originIdx === "id"`, use `parseBytes32(t, "commitment id")`.

---

## Scripts and repository findings

### X-01 · Medium · `LOCAL_ANVIL` guard is a string-prefix check, and the documented check does not exist

- **Where:** `script/deploy.sh:12-13` (claims "checked by chain id + empty dev-account history"), `:49-63`,
  `:65-68`. The claim is repeated in `docs/DEVELOPERS.md:410`.
- **Issue:**
  - The only guard is `case "$rpc" in http://127.0.0.1:*|http://localhost:*)`. No dev-account history check is
    implemented.
  - The chain-id check requires the real ids (11155111, 84532, 5318007), so it cannot tell a fork from the real network.
  - Anything listening on loopback that fronts a real network passes: a local node, an SSH tunnel or a local RPC proxy.
  - So do userinfo URLs such as `http://127.0.0.1:x@sepolia.base.org`. Verified: `cast chain-id` with that URL sent the
    request to `sepolia.base.org`, and the Cloudflare front end answered.
- **Impact:** The well-known anvil key (`deploy.sh:49`) signs real-testnet deployments. `GUARDIAN`, `CLEARER` and the
  controller owner default to `ME`, which is the public anvil address. Anyone could then control the deployed breaker or
  clearing stack (trip, unfreeze, setDestinations, close epochs). The funding sent comes from an account anyone can
  sweep.
- **Fix:** When `LOCAL_ANVIL=1`:
  1. Require `cast rpc --rpc-url "$rpc" anvil_nodeInfo` to succeed, or `web3_clientVersion` to start with `anvil/`, on
     every RPC.
  2. Parse the host properly and reject any `@` in the URL. Accept only the exact `http://127.0.0.1:<port>` or
     `http://localhost:<port>` forms.
  3. Correct the header and the docs. Do not use a nonce check: on a fork, the anvil address has the real chain's nonce.

### X-02 · Medium · `origins.sh` signs without chain checks and blind-signs an RPC-supplied digest

- **Where:** `origins/origins.sh:23-37` (no `cast chain-id` anywhere), `:110-111`.
- **Issue:**
  - Every `deploy-*`, settle and unwind command signs with the deployer keystore against whatever
    `SEPOLIA_RPC` or `BASE_SEPOLIA_RPC` points to. That could be mainnet, swapped chains, or a fork you meant to use only
    for rehearsal.
  - the settle command fetches `authorizationDigest(...)` from the RPC and signs it raw with the signer key
    (`cast wallet sign --no-hash`). A wrong or malicious RPC decides what the signer key signs.
- **Impact:** Real transactions on an unintended network with the operator's keystore. Arbitrary 32-byte signatures from
  the signer key. The header says that key holds no funds, but it is the settlement origin's authorisation key.
- **Fix:** Add `deploy.sh`'s `expect_chain` for both RPCs before any signing command. Check that `$adapter` has code.
  Compute the EIP-712 digest locally and compare it with the RPC's value before signing. The domain uses
  chainId 11155111 and the adapter address. Tools: `cast keccak` over the encoded struct, or `forge script` with
  `vm.signTypedData`-style helpers.

### X-03 · Medium · `evidence.sh` can label a mock run as a real origin and does not bind the hops

- **Where:** `script/evidence.sh:68` (label comes only from `--mock`), `:82-90`, `:94-113`, `:23-25`.
- **Issue:**
  - **Hop 1** accepts any log carrying one of the three topic0s, from any address.
    `src/harness/WracklineEmitter.sol:15,39` emits the identical `SettlementExecuted`, so a mock run without `--mock`
    prints "origin: REAL ORIGIN" and every row reads OK.
  - **Hop 2** accepts any Lasna tx in which the watch emitted logs. It does not check that the tx refers to the cited
    origin tx, or that the callback targets the gate.
  - **No chain-id checks:** a fork RPC can serve fabricated receipts.
- **Impact:** The tool exists so "a stranger can re-run" the evidence, yet it can certify a mock-origin run as a real
  settlement or saga integration, or cite an unrelated reactive tx.
- **Fix:**
  - Require the hop-1 emitter to be one of the watch's origins, read from the watch or the SDK's `DEPLOYMENTS`.
  - Detect the mock by calling `NOTICE()(string)` on the emitter. `WracklineEmitter` exposes "MOCK ORIGIN…". Set the
    label automatically, and FAIL if `--mock` disagrees with the chain.
  - Check that the Lasna tx carries the origin tx hash. Check that the gate receipt's commitment origin contract equals
    the hop-1 emitter.
  - Add `chain_is` checks as in `preflight.sh`.

### X-04 · Low · Destructive start, no atomic record, no resume

- **Where:** `script/deploy.sh:38-41` (`: > "$OUT"` before any check, including auth and chain id), `:71` (incremental
  `put`), `:144-149`.
- **Issue:** A re-run, or a typo such as the wrong stack against an existing `OUT_DIR`, truncates the previous record
  before anything else happens. A failure mid-way leaves a partial `.env` with no "incomplete" marker. The contracts
  deployed so far are funded orphans: watch or engine 0.5 REACT, receiver or vault 0.002 ETH. A re-run deploys and funds
  everything again. A broken vault-address prediction (`:149`) is caught, but only after the funded engine is already
  immutable.
- **Fix:** Write to `"$OUT.partial"` and `mv` it into place on success. Refuse to overwrite an existing `$OUT` unless
  `FORCE=1`. Support resume: when a component's address is present and its read-backs pass, skip deploying it. Print the
  orphaned addresses on failure (`trap … ERR`). `OUT_DIR` defaults to `deployments/`, which is not ignored.

### X-05 · Low · Read-back narrower than claimed; `set -e` gap

- **Where:** `script/deploy.sh:3-4` (claim), `:99-153`, `:126`.
- **Not read back:**
  - the watch's destination tuple (only `destinationsSet()==true`, `:127`)
  - the receiver's unfreeze delay
  - the vault's `SCOPE` and `TOKEN`
  - the detector's topic and rule (only the emitter and scope are checked)
  - the ledger's `TOKEN` and max obligations
  - the engine's chain ids, callback gas and max participants
  - the settlement vault's `TOKEN` and `_SERVICE_PROVIDER`
  - the funding balances
- **`set -e` gap:** `log "setDestinations tx $(send …)"` (`:126`). A command substitution that fails inside another
  command's arguments does not trigger `set -e`. Here the next line's read-back catches it, but the pattern is fragile.
- **Fix:** Add read-backs for each of these, where the contract exposes a getter. Write `tx="$(send …)"; log "… $tx"`.

### X-06 · Low · RPC variable naming is inconsistent

- **Where:** `script/deploy.sh:35-37` and `.env.example` use `RPC_SEPOLIA`, `RPC_BASE_SEPOLIA` and `RPC_LASNA`.
  `script/preflight.sh:20-22`, `script/evidence.sh:23-25`, `origins/origins.sh:23-24` and `docs/RUNBOOK.md:17-18` use
  `SEPOLIA_RPC`, `BASE_SEPOLIA_RPC` and `LASNA_RPC`. The SDK uses `WRACKLINE_RPC_*`.
- **Impact:** A user who follows `.env.example` has preflight and evidence silently read the public defaults, and
  origins.sh signs through the public RPC instead of the one they configured.
- **Fix:** In each script, write `SEPOLIA_RPC="${SEPOLIA_RPC:-${RPC_SEPOLIA:-https://…}}"` (and likewise for the
  others), print the RPC in use, and document one name.

### X-07 · Low · Secrets handling gaps

- **Where:** `origins/origins.sh:27,34-38`, `script/deploy.sh:53-54`, `.gitignore:6-12`.
- **Issues:**
  - One `PASSWORD_FILE` unlocks both the deployer and the settlement-origin signer keystores.
  - No script checks that the password file is outside the repo or has mode 600. `.gitignore` covers `.env`, `.env.*`,
    `*.key`, `*.keystore` and `keystore/`, but not names like `password`, `*.pass` or `pw.txt`.
  - `origins.sh` decrypts both keystores (`cast wallet address`) and requires `CREDITOR` even for the read-only
    `status` command and for usage.
  - `*.env` is not ignored. The tracked `*-deploy/live.env` and `origins/deployments/live.env` are intended and contain
    only addresses, tx hashes and bytes32 ids (verified). Nothing stops a secret going into a new `deployments/x.env`.
- **What is fine:** No script prints a key or password. The anvil key appears in `ps` output, and it is public.
- **Fix:**
  - Add `SIGNER_PASSWORD_FILE`.
  - Refuse password files under `$ROOT`, and those with `stat -c %a` (`stat -f %Lp` on macOS) other than `600` or `400`.
  - Resolve `ME` and `SIGNER` only in the commands that sign.
  - Add `*.pass`, `*password*` and `secrets/` to `.gitignore`. Consider an explicit allowlist for tracked env files.

### X-08 · Low · Timeouts around signing commands

- **Where:** `origins/origins.sh:53` (`timeout 60 cast send`), `:64` (`timeout 300 forge create … 2>/dev/null`).
- **Issue:** If the timeout fires after broadcast, the script reports "cast send failed" while the tx can still mine.
  A re-run repeats mint and approve. `initiateSaga` and `authorizeSettlement` revert on a duplicate and leave the run
  half-done. Discarding forge's stderr hides the reason for a failure.
- **Fix:** Run `cast send --async` to get the hash, record it, then wait with `cast receipt` under the timeout. On
  timeout, print the hash and exit with a distinct status. Keep stderr.

### X-09 · Low · Portability

- **Where:**
  - `timeout` in `preflight.sh:47`, `evidence.sh:48` and `origins.sh:53,58,64,157`
  - `sha256sum` in `verify-vendor.sh:184`
  - `${var,,}` in `preflight.sh:120,124,127` and `origins.sh:39-40`
  - `python3` in deploy, evidence and origins
- **Issue:** Stock macOS has no GNU `timeout`, and its bash is 3.2. Every `cast` call through the wrapper then fails.
  Preflight reports FAIL or unreachable for everything, evidence reports UNVERIFIED, and origins.sh errors on
  `${CREDITOR,,}`. `python3` is never checked with `command -v`.
- **Fix:** Fall back to `gtimeout`, or run without a timeout and warn. Use `shasum -a 256` when `sha256sum` is missing.
  Lowercase with `tr`. Add `command -v python3`, or use `cast`/`jq` for the JSON parsing.

### X-10 · Low · Vendor verification can pass vacuously

- **Where:** `origins/verify-vendor.sh:181-187`.
- **Issue:** Rows without a 64-hex SHA are skipped, so a manifest with zero valid rows passes. Files added to
  the two vendor directories but missing from the manifest are not detected, and `forge build` compiles them,
  because `src = vendor/<x>`.
- **Fix:** Count the verified rows and require 4. Compare `find vendor -name '*.sol'` with the manifest's file set.

### X-11 · Info · Interpolation smells

- **`script/evidence.sh:178`:** `python3 -c "print(int('$bal')-int('$pre'))"` builds Python source from RPC-derived
  values. Today they are digits from cast's `uint256` decoding, so it is not exploitable. Pass them through `sys.argv`.
- **`script/preflight.sh:70-107`:** the env-overridable origin-address variables are unquoted and never
  validated. A value containing spaces injects extra `cast` arguments. The calls are read-only. Validate with `is_addr`
  and quote.
- **`origins/origins.sh:69,123,149`:** the label goes into the tracked `deployments/txlog.md` unsanitised, so `|` or a
  newline breaks the table. Sanitise it the way `put` does.
- **`origins/origins.sh:157`:** an empty `cast code` result prints `-1` bytes.

### X-12 · Info · Foundry scripts

- **Signing:** Every script signs through `vm.startBroadcast()` with the CLI-supplied `--account`. None reads a private
  key from the environment.
- **Chain guard:** `script/DeployEmitter.s.sol` and `script/EmitMock.s.sol` lack the `block.chainid` guard that the
  other scripts have.
- **Silent truncation:** `script/Commit.s.sol:30,39,41` casts `uint128(AMOUNT)`, `uint128(MIN_ORIGIN_AMOUNT)` and
  `uint64(block.timestamp + RECLAIM_IN)`. An oversized value truncates silently. Add `require(x <= type(uint128).max)`
  or use SafeCast.

### X-13 · Info · CI supply chain

- **Where:** `.github/workflows/test.yml`.
- **Good:** `actions/checkout` is SHA-pinned, `permissions: {}` with job-level `contents: read`, and
  `persist-credentials: false`.
- **Gap:** `foundry-rs/foundry-toolchain@v1` and `actions/setup-node@v4` are tag-pinned, and the Foundry version is
  unpinned.
- **Fix:** Pin both by SHA and set `with: version: <tag>`.

### X-14 · Info · Git history secret scan: clean

- **Method:**
  - Ran `git log -p --all` over 25 commits and all refs: `main`, `experiments`, `devtools-webapp`, `design-moodboard`.
    The patch is saved at `web-scratch/history.patch`.
  - Extracted every 64-hex value, with or without `0x`: 76 unique values, listed in `web-scratch/hex64.txt` with their
    contexts in `hex64-context.txt`.
  - Derived the secp256k1 address of each value and compared it with all 43 addresses in the history. None matched.
  - Grepped for PEM blocks, mnemonics, `ghp_`, `github_pat_`, `AKIA`, `sk-`, `xox*`, keyed provider URLs and
    `key=`/`apikey=` parameters. Nothing found.
  - Checked every committed file name for `.env`, keystore, password and credential patterns. Only
    `.env.example` and the address-only `live.env` files matched.
- **Classification of the 64-hex hits:**
  - Tx hashes: `*_TX` entries, `receipt:`/`legs:` in tests and docs.
  - Commitment ids.
  - `*_KEY` entries in `live.env`. These are bytes32 obligation or saga keys used as topic1, not private keys.
  - Scopes and topics.
  - Solidity constants.
  - SHA-256 digests in `origins/vendor/MANIFEST.md`.
  - ABI words in test data.
  - The anvil default key at `script/deploy.sh:49`. It is public by design (see X-01).

  Tests use `generatePrivateKey()` at runtime and the obvious dummy `0x22…22`.
