# Cantina #1131 — Devnet evidence: `boost_buy_and_burn` does not decrement `virtual_quote_reserves`

All transactions are on Solana **devnet**. No mainnet transactions.

## What this proves

PumpSwap prices trades against `effective = pool_quote_vault + Pool.virtual_quote_reserves`,
with the documented invariant `virtual = boost_accounted − protocol_fees − creator_fees`.
`boost_buy_and_burn` spends quote from the boost vault into the pool quote vault and burns
base, but never decrements `virtual_quote_reserves`. After burns totalling `B`, effective
reserves exceed real backing (`quote_vault + boost_vault`) by exactly `B`, and sells are
priced on the inflated reserves.

## The live devnet pool

- Pool: `94aK47TUGgmw5UoHTajNNydQs293UuV7yfPs4s9KNdDc`
- Base mint: `JBm1LtoLWMoqUPMLGUM6UZAevGgzfEnPqYtNdHHXpump`, quote mint: WSOL
- Pool base vault: `4dg5di6RwmiZyp1HsL85ZieqFcYXKp4qYLYHVFVQkZrK`
- Pool quote vault: `Fr2wBuk2UJQEqz4aHWiN2qSVeAVLyxp6QD9L2gtHuGVe`
- Boost vault ATA: `2JKZjJMYGNLXneyLKCUHRYwmuoBYL3m9qJJo4KC1vsBG`
- Global config: `ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw`, `boost_authority = 33MxwC33Eqgmon152hBcpEYuXUmf2kaK1P74wVz3ry8k`

### Migration allocated the boost (the production allocation path)

Migration + InitBoost tx `3hFwSujxYVS7LoAggYnR9hHnX1gsnyWrQx5KVuW7kWZoHVxEUJ1bXPfQEXybznqSuYTNJpsChjKP549uaesQyFpz`
(slot 517327735). Post balances: boost ATA = `1,381,488,980`, quote vault = `73,255,077`.

### 29 authorized burns drained it; `virtual` never moved

29 successful `boost_buy_and_burn` transactions signed by the boost authority
`33MxwC33…` (first `23VyZqQmFzMCL4JbgRhhYYxBhrgxWkXABq8Vt7pLeXbwKDdhNgJbtMB64qpqTMMrqdYpc61DttaKuDbTTuLnfWFd`,
last `5KmYCsgwLe3uLj5Ra3zkT4WbwhBE9MP5soCTfVfwg7ycK9WHbZ8eNncV6TUrCxfHYxwhx7cibcoRcBBtKtczJpW5`).
Each moved `quote_amount_in` from the boost ATA to the quote vault and burned base.
Total `quote_amount_in` = **1,381,488,980** — the entire allocation; boost ATA is now 0.
Full list with per-tx token deltas: `burns-94aK.json` (reproduce with `node burns.mjs`).

Today the pool still reads `virtual + protocol_fees + creator_fees = 1,381,488,980`
(boost accounted) while the boost ATA holds 0. **Phantom = 1,381,488,980 lamports.**
If burns decremented `virtual`, boost accounted would be 0.

### Who controls burns

Only the global `boost_authority`. My burn attempt signed by a non-authority trader
(`9PNTxGMKT4ZNSru3fdbmY2RaELHdUuXLy4jUb9rJzjMa`) landed on-chain and failed:
tx `5VEa1kCeHVYHoHhsQTPEUm24bqPFaX8LY7W9qPiQerabUgxRyC1FseXwvPSASSf1yRMaBeDy9HJYUWnrmRCzJ6Q3`,
error `InvalidAdmin (6005)`, log shows Left `33MxwC33…` vs Right `9PNTxGMK…`.
That is why the authorized-burn signatures above are the authority's own devnet burns
on this pool — a researcher cannot sign an authorized burn.

### My buy/sell on the phantom pool (9 Dec 2026)

Trader `9PNTxGMKT4ZNSru3fdbmY2RaELHdUuXLy4jUb9rJzjMa`:

- Buy 50,000,000 lamports: `4AY54ZwL2JN3dcK3ktxhj7Dyb34sYj6GD2BJdLYPhBPT5X6qkM26ZLx1zsEYLHEZBBbk5BW4umVHSddnAam5moUR`
  → received 8,338,155,853,431 base.
- Sell all base: `2j1wNRBwSd2gqTrzYyLpj2qh4hLciS9BP1ikbLrsKT8GsodnySy4hGeSdrNnWGXBJ32KMFeZZkA5tMPSe8tbKFEL`
  → received **48,765,595** lamports.
- At the pre-sell reserves, gross payout at actual (phantom) reserves = 49,382,882;
  gross payout at fair backing reserves = 25,737,446. Net of the same fee rate, the
  fair payout would be 25,415,727. **The seller extracted 23,349,868 lamports beyond
  backing-based pricing** — the payout is 1.92× the fair amount for the same base.

Readings (lamports / base units):

| Reading | virtual | fees (proto+creator) | quote vault | boost ATA | effective | backing | phantom |
|---|---|---|---|---|---|---|---|
| R0 before buy | 1,381,484,183 | 4,797 | 1,454,327,259 | 0 | 2,835,811,442 | 1,454,327,259 | 1,381,488,980 |
| R1 after buy | 1,380,922,700 | 566,280 | 1,504,281,333 | 0 | 2,885,204,033 | 1,504,281,333 | 1,381,488,980 |
| R2 after sell | 1,380,361,216 | 1,127,764 | 1,455,469,812 | 0 | 2,835,831,028 | 1,455,469,812 | 1,381,488,980 |

Trades only move `virtual` by fee accrual; the phantom is untouched by trading.
Trader balances: WSOL 120,000,000 → 70,000,000 (buy) → 118,765,595 (sell);
base 0 → 8,338,155,853,431 → 0. Fees kept by the pool across my round trip:
protocol 3,531 → 830,200, creator 1,266 → 297,564.

### No-burn control

My own pool `7armXSk7SRTzpVRBLyx8u7eEvBuWTbX2LCNPSZsDTyzA` (base mint
`E1Cw8mk2YTsbPC27WGFiYuNFFPSkdMptiwjfTr49UyXa`, virtual = 0, no boost), trader
`68Xfk2bbG72H9VvFFk5qMf4aMdEX1n5oeF4kT7bUmFNw`:

- Buy 50,000,000: `5f3aeCyW6DoZhwq7Xn5VJbwgeY6Whqhim3GMA9PYvFhGMrentx29CHmEm8rChFBJXsMXMSpqPvfZ1d8HZyXfPLu7`
- Sell all: `3VK8y2FsMpFUdGBQob2Mxmw1Vi6ymoEK3gypxDuExWPtF2uFbnh7g1gMqhVNDM1Ek9AbThiFefx5KcXgGxQ9minM`
  → received 49,718,598. Gross actual = gross fair = 49,868,204; **skim = 0**.

## Reproduce

```sh
npm install
# create devnet keypairs (creator + two traders) and fund them with devnet SOL:
#   devnet-keypair.json, traderA.json, traderB.json  (JSON byte arrays)
node burns.mjs          # reconstructs the 29 authorized burns -> burns-94aK.json
node migration.mjs      # migration allocation -> migration-94aK.json
node fallback-flow.mjs  # buy / burn-attempt / sell + control -> evidence-fallback.json
python3 render-video.py flow-log-final.txt devnet-flow.mp4
```

Note on the originally planned self-created-pool flow: `init_boost` on a directly
created pool leaves `virtual = 0` and burns against unaccounted balance fail — boost
is allocated at migration (as in the pool above), which is why this evidence uses a
migration-allocated live pool. A bonding-curve completion + migration on devnet needs
roughly 85+ SOL of curve buys, and the resulting authorized burn still requires the
global boost authority's signature, so the authority's own burns on this pool are the
authorized-burn evidence.

## Files

- `devnet-flow.mp4` — video of the full run (migration/burn summary + live flow log)
- `flow-log-final.txt` — full run log shown in the video
- `evidence-fallback.json` — structured readings, signatures, skim math
- `burns-94aK.json`, `migration-94aK.json` — reconstructed on-chain history
