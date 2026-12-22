# Guanaco integration notes

Source: github.com/guanaco-fi/docs (contract specification, release notes).

## What the covenant enforces (V1)
- Spends use transaction version 2.
- The successor pool output sits at the same index as the spent pool input, with the same token category and locking bytecode.
- totalFee = |pool BCH change| * numerator / denominator (integer division).
- An allocation output pays the fixed buyback P2PKH at least totalFee / 10. Allocation outputs sit at the end of the
  transaction in reverse pool-input order: for the pool at input i, output index = outputCount - 1 - i.
- The pool keeps the other 90% of the fee: (newPoolBch - lpFee) * newPoolTokens >= oldPoolBch * oldPoolTokens.
- The withdraw path needs a signature from the pool creator's key. Trades use an empty unlocking stack plus the redeem script.

## Fee tiers
Levels 0 to 3 are documented: 0.01%, 0.05%, 0.3%, 1%. Release 1.1.0 added 0.1%, 0.2% and 0.5%.
Confirmed from 26 live pool scripts (all rebuilt to their own on-chain address): level 4 is 0.1% and level 5 is 0.2%.
Level 6 (probably 0.5%) has not been seen yet. Verification tries every tier, so the level number is only a hint.

## What is built (read-only)
- `src/lib/defi/guanacoMath.ts`: quotes and a covenant check written from the rules above.
- `src/lib/defi/guanaco.ts`: indexer reader and best-pool comparison.
- Swap sheet: an "On Guanaco" row showing what the same amount would get from Guanaco. Swaps still run on Cauldron.

## Pool data (api.guanaco.fi/v1/pools)
Each pool lists: category, feeLevel, lockingBytecode (P2SH32), owner (the creator's withdrawal key hash), satoshis,
tokenAmount, txid, vout, version, state. `total` gives the pool count.

## Pool verification (built and tested against a real pool)
`src/lib/defi/guanacoScript.ts` rebuilds the pool script from `owner` and a fee tier, using the docs' CashAssembly. For the real
pool at block 982259 (level 3, 1%) the rebuilt 108-byte script hashes exactly to its on-chain locking bytecode.
Purze therefore checks every pool itself:
- A pool is used only if the rebuilt script hashes to its own locking bytecode. The fee comes from that proof, not the indexer.
- A pool whose owner and address do not match is dropped. A pool with no owner or address data is never quoted.
- The 0.1% and 0.2% fragments follow the same rule as the documented tiers (multiply by the numerator unless it is one, then divide),
  and real pools at those tiers match. The 0.5% fragment is assumed the same way and is untested until such a pool exists.

## Swap builder (preview only so far)
- `guanacoSwapPlan.ts`: plans the swap as data (pool input 0, pool output 0, wallet coins after, allocation output last) and
  re-checks the finished plan from scratch: pool rules, value and token conservation, wallet outputs, network fee cap.
- `guanacoTx.ts`: turns a plan into a libauth-shaped transaction and compares any transaction (for example the signed one) with the plan.
- `guanacoSwap.ts`: wallet glue. It rebuilds the pool script and matches it to the pool's address, reads the pool coin from the chain,
  plans, signs the wallet inputs with Purze's existing signer (the pool input is already complete), decodes the signed transaction and
  compares it with the plan. `prepareGuanacoSwap` never sends; `submitGuanacoSwap` is separate and is not called anywhere yet.
- Swap sheet: a "Preview" button shows when Guanaco would pay more than Cauldron for the same amount. It only prepares and shows the result.
- Nothing in the Cauldron swap, limit orders, Autopilot or grids was changed.

## Before sending is switched on
1. Check several previews on a phone for both buys and sells, including a token with an NFT coin in the wallet.
2. Add a confirm step and a broadcast guard like the Cauldron one (`canBroadcast`), then call `submitGuanacoSwap`.
3. Test with a very small mainnet trade first.
4. Small trades carry a fixed cost: the allocation output is topped up to dust (546 sats).
