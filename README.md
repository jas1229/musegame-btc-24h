[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/jas1229/musegame-btc-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/jas1229/musegame-btc-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# BTC race bot — momentum-tilted exposure ladder, 24 h (main.ts)

A long-only cbBTC/USDC bot for the make.fun bounty
`btc-race-24h-20261201-1800`: 1-minute bars, orders fill at the next bar's
open, $1,000 of paper money to start, and a 4 bp fee plus 2 bp of slippage
plus pool price impact on every fill. The bot was first built for the
`btc-race-4h-20261201-1000` race (repo `musegame-btc`); the strategy and
every parameter are the same here, and it was re-graded on this race's
own 24-hour dev window before being entered.

## How it trades

The starting observation is that one-minute BTC returns are close to
noise. Over the 1,440-bar dev window, the lag-1 autocorrelation of
non-overlapping 5/15/30/60-minute block returns is about 0.05–0.11, and
the next block's mean return is roughly its unconditional mean. So
short-horizon timing has no edge; the only edge that survives is the
drift of being long (this dev window rose +2.87% from first close to
last). Full-size round trips lose about 20 bps each to fees, slippage
and impact, so the bot does the opposite of churning at full size:

- **Deploys the full $1,000 on the first tradeable bar** and stays
  mostly long from then on.
- **Tilts exposure with short-term momentum**: 100% of equity while
  EMA(5) is above EMA(15), 72% while it is below.
- **Walks between those targets in $100 steps**, the minimum notional,
  at most one order per bar. Buys spend exactly $100; sells are sized
  to $105 at the latest close, a buffer so the fill stays above the
  $100 minimum. One step costs ~7 bps of $100 (~$0.07) instead of
  ~20 bps of a full-size round trip.
- A momentum flip therefore sheds about 3 × $105 across 3 bars and
  buys back $100 at a time when momentum turns back up. Exposure never
  goes above 100%, never short, never leveraged — max drawdown on this
  dev window was 1.96% (limit 25%).

Fully deterministic: float64 EMAs computed from closes only. No clock,
no randomness, no network, no files, no environment reads. Two runs on
the same data produce the same orders (the kit grader confirms
`reproduced: true`).

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, standard library only).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `sdk/makefun-bars.ts` protocol shim.
- `LICENSE` — MIT.

## Local dev-grade results (kit grader, exact)

Command: `node cli/makefun.mjs grade-local --kit <kit> --bot <this dir>
--driver process` (dev window: 1,440 bars, 24 h, ending at the opening).

| Parameter set | Net PnL | Trades | Max DD | Fees | PnL at 2× fees |
|---|---|---|---|---|---|
| **EMA5/15, low 72%, $100/$105 steps (chosen)** | **+$7.155** | **161** | **1.961%** | **$7.284** | **−$0.155** |

The parameters were picked on the 4-hour race's dev window (low 72% sat
in the middle of the frontier there: +$13.18, 152 trades, still +$4.11
with every fee doubled) and were NOT re-tuned on this window, so as not
to overfit it. The chosen set clears this race's dev gate (PnL > $0) and
the guardrails (≥20 trades, DD ≤25%).

Other approaches tried in a local simulator on the 4-hour window (it
replicates the harness fill model and was verified against the grader):

- Full-size momentum scalping (EMA cross, take-profit 40–90 bp /
  stop-loss 25–40 bp, 40–60% size, holds of 12–20 bars): **−$23 to
  −$31**, 64–92 trades. The 1-bar fill latency plus ~20 bp round-trip
  cost beats the signal.
- Stricter entries (15-min return above 15–25 bp, take-profit 100–250 bp,
  stop-loss 40–100 bp, holds up to 120 bars): **−$15 to −$26** — still
  negative; the window's drift is only +0.2 bp/min against 7.5 bp/min
  of noise.
- Ladder with hysteresis (switch targets only outside a ±3–6 bp EMA
  spread): dev PnL up to +$16.67, but only 6–8 trades in the quietest
  4-hour block — too close to the race's 20-trade minimum. Rejected.
- Ladder with low 50–60%: more trades (250–480) but dev PnL falls to
  −$26…+$4.

## What the race window decides

The dev window only gates entry; the prize is decided by the unseen
24-hour race window. This bot's expected race PnL is roughly 87% average
exposure × that window's BTC drift, minus ~$7 of fees per 24 h. It wins
if BTC drifts up or stays flat in those 24 hours and loses if BTC falls
hard — the same as any long-only bot, but with less cost drag than a
frequent full-size scalper.

## Submission

Repo: `jas1229/musegame-btc-24h` (public, created after the competition
opened Dec 1, 2026 18:00 UTC). Submit before Tue Dec 2, 2026 12:00 PM CST
/ 18:00 UTC. Transcripts: the same agent sessions that built the bot for
the 4-hour race (`transcripts2.tar.gz` from `btc-race-4h-20261201-1000`),
reused — the bot source is byte-identical, only this README changed.
